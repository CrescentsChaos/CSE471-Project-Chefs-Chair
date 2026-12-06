// Waitlist engine: when a table frees up, offer it to the first waiting customer whose request fits.
// The offered table is held (see getBusyTableIds in utils/slots.js) for OFFER_MINUTES; if the customer
// does not confirm in time the offer expires and the table goes to the next customer in line.
const Waitlist = require("../models/Waitlist");
const Restaurant = require("../models/Restaurant");
const { findFreeTable, slotStartMs } = require("../utils/slots");
const { createNotification } = require("./notifications");
const { sendEmail, esc } = require("../utils/email");

const OFFER_MINUTES = Number(process.env.WAITLIST_OFFER_MINUTES) || 15;
const OFFER_MS = OFFER_MINUTES * 60 * 1000;
const APP_URL = process.env.APP_URL || "http://localhost:5173";

// Position in the queue for the same date + start time (1 = first). Offered/Waiting entries both count.
async function queuePosition(entry) {
  // `restaurant` may be populated (an object with _id) or a plain id
  const restaurantId = entry.restaurant && entry.restaurant._id ? entry.restaurant._id : entry.restaurant;
  const ahead = await Waitlist.countDocuments({
    restaurant: restaurantId,
    date: entry.date,
    startTime: entry.startTime,
    status: { $in: ["Waiting", "Offered"] },
    $or: [
      { createdAt: { $lt: entry.createdAt } },
      { createdAt: entry.createdAt, _id: { $lt: entry._id } },
    ],
  });
  return ahead + 1;
}

async function sendOffer(entry, restaurant) {
  const when = `${entry.date} at ${entry.startTime}`;
  const message = `Table ${entry.offeredTableLabel} at ${restaurant.name}, ${when}, is held for you for ${OFFER_MINUTES} minutes. Confirm it in My Reservations.`;
  try {
    await createNotification(entry.customerId, {
      type: "waitlist-offer",
      title: "Table available",
      message,
      data: { waitlistId: String(entry._id) },
    });
  } catch (err) {
    console.error("Could not create waitlist notification:", err.message);
  }
  sendEmail({
    to: entry.customerEmail,
    subject: `A table is available at ${restaurant.name}`,
    text: `${message}\n\nOpen ${APP_URL} to confirm.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px"><h2>Table available</h2><p>${esc(message)}</p><p><a href="${esc(APP_URL)}">Open the app to confirm</a></p></div>`,
  });
}

// Offer free tables to waiting customers of one date, in the order they joined
async function runProcess(restaurantId, date) {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) return;

  const waiting = await Waitlist.find({ restaurant: restaurantId, date, status: "Waiting" }).sort({ createdAt: 1, _id: 1 });
  for (const entry of waiting) {
    if (slotStartMs(entry.date, entry.startTime) <= Date.now()) {
      await Waitlist.updateOne({ _id: entry._id, status: "Waiting" }, { status: "Expired" });
      continue;
    }
    const table = await findFreeTable(restaurant, entry);
    if (!table) continue;

    const offered = await Waitlist.findOneAndUpdate(
      { _id: entry._id, status: "Waiting" },
      {
        status: "Offered",
        offeredTableId: table._id,
        offeredTableLabel: table.label,
        offerExpiresAt: new Date(Date.now() + OFFER_MS),
      },
      { new: true }
    );
    if (offered) await sendOffer(offered, restaurant);
  }
}

// Runs one at a time, so two cancellations at once can never offer the same table to two people
// (one server process; use a database lock if you ever run several).
let queue = Promise.resolve();
function processWaitlist(restaurantId, date) {
  queue = queue
    .then(() => runProcess(restaurantId, date))
    .catch((err) => console.error("Waitlist processing failed:", err));
  return queue;
}

// For changes that are not tied to one date (e.g. the owner added tables)
async function processAllDates(restaurantId) {
  const dates = await Waitlist.distinct("date", { restaurant: restaurantId, status: "Waiting" });
  for (const date of dates) await processWaitlist(restaurantId, date);
}

// Offers nobody confirmed in time: mark them expired and pass the table on
async function expireStaleOffers() {
  const stale = await Waitlist.find({ status: "Offered", offerExpiresAt: { $lte: new Date() } });
  for (const entry of stale) {
    const expired = await Waitlist.findOneAndUpdate(
      { _id: entry._id, status: "Offered" },
      { status: "Expired" },
      { new: true }
    );
    if (!expired) continue; // confirmed or left at the same moment
    try {
      await createNotification(expired.customerId, {
        type: "waitlist-expired",
        title: "Waitlist offer expired",
        message: `Table ${expired.offeredTableLabel} for ${expired.date} at ${expired.startTime} went to the next person.`,
        data: { waitlistId: String(expired._id) },
      });
    } catch (err) {
      console.error("Could not create notification:", err.message);
    }
    await processWaitlist(expired.restaurant, expired.date);
  }
}

// Check for expired offers every 15 seconds
function startWaitlistSweeper() {
  const timer = setInterval(() => {
    expireStaleOffers().catch((err) => console.error("Waitlist sweep failed:", err));
  }, 15000);
  timer.unref();
}

module.exports = {
  OFFER_MINUTES,
  queuePosition,
  processWaitlist,
  processAllDates,
  expireStaleOffers,
  startWaitlistSweeper,
};

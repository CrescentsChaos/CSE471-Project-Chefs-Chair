// Waitlist engine: when a table frees up, offer it to the first waiting customer whose request fits.
// The offered table is held (see loadHolds in utils/slots.js) for OFFER_MINUTES; if the customer
// does not confirm in time the offer expires and the table goes to the next customer in line.
const Waitlist = require("../models/Waitlist");
const VenueConfig = require("../models/VenueConfig");
const { findFreeTable, slotStartMs, todayLocal } = require("../utils/slots");
const { createNotification } = require("./notifications");
const { sendWaitlistOfferEmail } = require("./emailService");

const OFFER_MINUTES = Number(process.env.WAITLIST_OFFER_MINUTES) || 15;
const OFFER_MS = OFFER_MINUTES * 60 * 1000;
const ACTIVE = ["Waiting", "Offered"];

// Position in the queue for the same date + start time (1 = first). Offered/Waiting entries both count.
async function queuePosition(entry) {
  const ahead = await Waitlist.countDocuments({
    date: entry.date,
    startTime: entry.startTime,
    status: { $in: ACTIVE },
    $or: [
      { createdAt: { $lt: entry.createdAt } },
      { createdAt: entry.createdAt, _id: { $lt: entry._id } },
    ],
  });
  return ahead + 1;
}

async function sendOffer(entry) {
  try {
    await createNotification(entry.customerId, {
      type: "waitlist-offer",
      title: "Table available",
      message: `Table ${entry.offeredTableLabel} on ${entry.date} at ${entry.startTime} is held for you for ${OFFER_MINUTES} minutes. Confirm it in My Reservations.`,
      data: { waitlistId: String(entry._id) },
    });
    await sendWaitlistOfferEmail(entry, OFFER_MINUTES);
  } catch (err) {
    console.error("Could not create waitlist notification:", err.message);
  }
}

// Offer free tables to waiting customers of one date, in the order they joined
async function runProcess(date) {
  const venue = await VenueConfig.getSingleton();

  const waiting = await Waitlist.find({ date, status: "Waiting" }).sort({ createdAt: 1, _id: 1 });
  for (const entry of waiting) {
    if (slotStartMs(entry.date, entry.startTime) <= Date.now()) {
      await Waitlist.updateOne({ _id: entry._id, status: "Waiting" }, { status: "Expired" });
      continue;
    }
    const table = await findFreeTable(venue, {
      date: entry.date,
      timeSlot: entry.startTime,
      endTime: entry.endTime,
      partySize: entry.partySize,
      seatingArea: entry.seatingPreference,
    });
    if (!table) continue;

    const offered = await Waitlist.findOneAndUpdate(
      { _id: entry._id, status: "Waiting" },
      {
        status: "Offered",
        offeredTableId: table._id,
        offeredTableLabel: table.tableNumber,
        offerExpiresAt: new Date(Date.now() + OFFER_MS),
      },
      { new: true }
    );
    if (offered) await sendOffer(offered);
  }
}

// Runs one at a time, so two cancellations at once can never offer the same table to two people
// (one server process; use a database lock if you ever run several).
let queue = Promise.resolve();
function processWaitlist(date) {
  queue = queue
    .then(() => runProcess(date))
    .catch((err) => console.error("Waitlist processing failed:", err));
  return queue;
}

// For changes that are not tied to one date (e.g. the owner added tables)
async function processAllDates() {
  const dates = await Waitlist.distinct("date", { status: "Waiting" });
  for (const date of dates) await processWaitlist(date);
}

// Close entries whose time slot has started, then handle offers nobody confirmed in time
async function expireStaleOffers() {
  const started = await Waitlist.find({ status: { $in: ACTIVE }, date: { $lte: todayLocal() } });
  for (const entry of started) {
    if (slotStartMs(entry.date, entry.startTime) <= Date.now()) {
      await Waitlist.updateOne({ _id: entry._id, status: { $in: ACTIVE } }, { status: "Expired" });
    }
  }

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
    await processWaitlist(expired.date);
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

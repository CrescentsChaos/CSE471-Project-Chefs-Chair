const Restaurant = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const Waitlist = require("../models/Waitlist");
const { asyncHandler, httpError, assertRestaurantOwner, assertEmail, assertCentral } = require("../utils/helpers");
const {
  assertValidDate,
  parsePartySize,
  normalizeSeatingPreference,
  computeValidatedSlot,
  slotStartMs,
  matchingTables,
  hasTableConflict,
  findFreeTable,
} = require("../utils/slots");
const { OFFER_MINUTES, queuePosition, processWaitlist, expireStaleOffers } = require("../services/waitlist");
const { onReservationConfirmed } = require("../services/confirmations");

// Entry as JSON + its live queue position
async function withPosition(entry) {
  const json = entry.toObject ? entry.toObject() : entry;
  const active = ["Waiting", "Offered"].includes(json.status);
  return { ...json, position: active ? await queuePosition(entry) : null, offerMinutes: OFFER_MINUTES };
}

function loadOwnEntry(entry, user) {
  if (!entry) throw httpError(404, "Waitlist entry not found");
  if (String(entry.customerId) !== String(user.id)) throw httpError(403, "This is not your waitlist entry");
  return entry;
}

// POST /api/waitlist   (customer) - only allowed when the slot really has no free table
exports.joinWaitlist = asyncHandler(async (req, res) => {
  const { restaurantId, date, startTime, partySize, seatingPreference, customerName, customerEmail, customerPhone, specialRequests } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) throw httpError(400, "customerName is required");
  const email = assertEmail(customerEmail);
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);
  const area = normalizeSeatingPreference(seatingPreference);

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  assertCentral(restaurant);

  const slot = computeValidatedSlot(restaurant, startTime);
  if (slotStartMs(date, slot.startTime) <= Date.now()) {
    throw httpError(400, "This time slot has already started");
  }
  if (matchingTables(restaurant, parsedPartySize, area).length === 0) {
    throw httpError(400, "No table at Chef's Table can seat this party in that seating area");
  }

  const request = { date, startTime: slot.startTime, endTime: slot.endTime, partySize: parsedPartySize, seatingPreference: area || "any" };
  if (await findFreeTable(restaurant, request)) {
    throw httpError(409, "A table is available for this slot - please book it directly instead of joining the waitlist");
  }

  const duplicate = await Waitlist.exists({
    restaurant: restaurant._id,
    customerId: String(req.user.id),
    date,
    startTime: slot.startTime,
    status: { $in: ["Waiting", "Offered"] },
  });
  if (duplicate) throw httpError(409, "You are already on the waitlist for this slot");

  const entry = await Waitlist.create({
    restaurant: restaurant._id,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    specialRequests: specialRequests ? String(specialRequests).trim() : "",
    ...request,
  });

  // A table may have been freed between the check above and the insert: make sure nobody is left waiting for it
  await processWaitlist(restaurant._id, date);

  res.status(201).json(await withPosition(await Waitlist.findById(entry._id)));
});

// GET /api/waitlist/my   (customer)
exports.getMyWaitlist = asyncHandler(async (req, res) => {
  await expireStaleOffers();
  const entries = await Waitlist.find({ customerId: String(req.user.id) })
    .populate("restaurant", "name")
    .sort({ createdAt: -1 })
    .limit(50);
  res.json(await Promise.all(entries.map(withPosition)));
});

// PATCH /api/waitlist/:id/leave   (customer) - allowed any time while waiting or holding an offer
exports.leaveWaitlist = asyncHandler(async (req, res) => {
  loadOwnEntry(await Waitlist.findById(req.params.id), req.user);

  // returns the entry as it was BEFORE the update (null if it was already closed)
  const before = await Waitlist.findOneAndUpdate(
    { _id: req.params.id, status: { $in: ["Waiting", "Offered"] } },
    { status: "Left" }
  );
  if (!before) throw httpError(400, "You are no longer on this waitlist");

  // If we were holding a table, hand it to the next person right away
  if (before.status === "Offered") await processWaitlist(before.restaurant, before.date);

  res.json(await withPosition(await Waitlist.findById(before._id)));
});

// Offer cannot be completed (table gone): put the customer back in line and let the queue run
async function returnToQueue(entry) {
  await Waitlist.updateOne(
    { _id: entry._id, status: "Offered" },
    { status: "Waiting", offeredTableId: null, offeredTableLabel: "", offerExpiresAt: null }
  );
  await processWaitlist(entry.restaurant, entry.date);
}

// POST /api/waitlist/:id/confirm   (customer) - take the offered table before the offer expires
exports.confirmOffer = asyncHandler(async (req, res) => {
  const entry = loadOwnEntry(await Waitlist.findById(req.params.id), req.user);

  if (entry.status !== "Offered") {
    throw httpError(400, `This waitlist spot is ${entry.status.toLowerCase()}, so there is nothing to confirm`);
  }
  if (entry.offerExpiresAt <= new Date()) {
    await expireStaleOffers();
    throw httpError(410, "This offer has expired and the table was passed to the next customer");
  }
  if (slotStartMs(entry.date, entry.startTime) <= Date.now()) {
    await Waitlist.updateOne({ _id: entry._id, status: "Offered" }, { status: "Expired" });
    throw httpError(400, "This time slot has already started");
  }

  const restaurant = await Restaurant.findById(entry.restaurant);
  const table = restaurant && restaurant.tables.id(entry.offeredTableId);
  const tableOk = table && table.isActive !== false && table.capacity >= entry.partySize;
  // The entry's own hold is ignored here; any other booking on that table blocks us
  const conflict = tableOk
    ? await hasTableConflict({
        restaurantId: restaurant._id,
        tableId: table._id,
        date: entry.date,
        startTime: entry.startTime,
        endTime: entry.endTime,
        excludeWaitlistId: entry._id,
      })
    : true;
  if (!tableOk || conflict) {
    await returnToQueue(entry);
    throw httpError(409, "That table is no longer available. You are still on the waitlist.");
  }

  // Create the reservation first (the hold keeps everybody else off the table), then close the offer atomically
  const reservation = await Reservation.create({
    restaurant: restaurant._id,
    customerId: entry.customerId,
    customerName: entry.customerName,
    customerEmail: entry.customerEmail,
    customerPhone: entry.customerPhone,
    date: entry.date,
    startTime: entry.startTime,
    endTime: entry.endTime,
    partySize: entry.partySize,
    seatingPreference: table.seatingArea,
    tableId: table._id,
    tableLabel: table.label,
    specialRequests: entry.specialRequests,
    status: "Confirmed", // the restaurant itself offered this table, so no extra approval step
  });

  const claimed = await Waitlist.findOneAndUpdate(
    { _id: entry._id, status: "Offered", offerExpiresAt: { $gt: new Date() } },
    { status: "Confirmed", reservation: reservation._id },
    { new: true }
  );
  if (!claimed) {
    await Reservation.deleteOne({ _id: reservation._id }); // offer expired or was taken a moment ago
    throw httpError(409, "This offer is no longer available");
  }

  await onReservationConfirmed(reservation).catch((err) =>
    console.error("Confirmation QR/email failed:", err.message)
  );
  res.status(201).json(reservation);
});

// GET /api/waitlist/restaurant/:restaurantId?date=YYYY-MM-DD   (owner/admin) - people currently in the queue
exports.getRestaurantWaitlist = asyncHandler(async (req, res) => {
  await assertRestaurantOwner(req.params.restaurantId, req.user);
  await expireStaleOffers();
  const filter = { restaurant: req.params.restaurantId, status: { $in: ["Waiting", "Offered"] } };
  if (req.query.date) filter.date = assertValidDate(req.query.date);
  const entries = await Waitlist.find(filter).sort({ date: 1, startTime: 1, createdAt: 1 });
  res.json(await Promise.all(entries.map(withPosition)));
});

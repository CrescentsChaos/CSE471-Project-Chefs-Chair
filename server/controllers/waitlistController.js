const VenueConfig = require("../models/VenueConfig");
const Reservation = require("../models/Reservation");
const Waitlist = require("../models/Waitlist");
const { asyncHandler, httpError, assertEmail } = require("../utils/helpers");
const {
  assertValidDate,
  parsePartySize,
  normalizeSeatingPreference,
  computeValidatedSlot,
  slotStartMs,
  matchingTables,
  bufferMinutesOf,
  getBusyTableNumbers,
  findFreeTable,
} = require("../utils/slots");
const { OFFER_MINUTES, queuePosition, processWaitlist, expireStaleOffers } = require("../services/waitlist");
const { onReservationConfirmed, sendOwnerNewReservationAlert } = require("../services/confirmations");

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
  const { date, partySize, customerName, customerEmail, customerPhone, specialRequests } = req.body;
  const rawTimeSlot = req.body.timeSlot ?? req.body.startTime;
  const rawArea = req.body.seatingArea ?? req.body.seatingPreference;

  if (!customerName || !String(customerName).trim()) throw httpError(400, "customerName is required");
  const email = customerEmail && String(customerEmail).trim() ? assertEmail(customerEmail) : "";
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);
  const area = normalizeSeatingPreference(rawArea);

  const venue = await VenueConfig.getSingleton();
  const slot = computeValidatedSlot(venue, rawTimeSlot);
  if (slotStartMs(date, slot.timeSlot) <= Date.now()) {
    throw httpError(400, "This time slot has already started");
  }
  if (matchingTables(venue, parsedPartySize, area).length === 0) {
    throw httpError(400, "No table at Chef's Chair can seat this party in that seating area");
  }

  const request = {
    date,
    timeSlot: slot.timeSlot,
    endTime: slot.endTime,
    partySize: parsedPartySize,
    seatingArea: area || "any",
  };
  if (await findFreeTable(venue, request)) {
    throw httpError(409, "A table is available for this slot - please book it directly instead of joining the waitlist");
  }

  const duplicate = await Waitlist.exists({
    customerId: String(req.user.id),
    date,
    startTime: slot.timeSlot,
    status: { $in: ["Waiting", "Offered"] },
  });
  if (duplicate) throw httpError(409, "You are already on the waitlist for this slot");

  const entry = await Waitlist.create({
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    specialRequests: specialRequests ? String(specialRequests).trim() : "",
    date,
    startTime: slot.timeSlot,
    endTime: slot.endTime,
    partySize: parsedPartySize,
    seatingPreference: area || "any",
  });

  // A table may have been freed between the check above and the insert: make sure nobody is left waiting for it
  await processWaitlist(date);

  res.status(201).json(await withPosition(await Waitlist.findById(entry._id)));
});

// GET /api/waitlist/my   (customer)
exports.getMyWaitlist = asyncHandler(async (req, res) => {
  await expireStaleOffers();
  const entries = await Waitlist.find({ customerId: String(req.user.id) }).sort({ createdAt: -1 }).limit(50);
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
  if (before.status === "Offered") await processWaitlist(before.date);

  res.json(await withPosition(await Waitlist.findById(before._id)));
});

// Offer cannot be completed (table gone): put the customer back in line and let the queue run
async function returnToQueue(entry) {
  await Waitlist.updateOne(
    { _id: entry._id, status: "Offered" },
    { status: "Waiting", offeredTableId: null, offeredTableLabel: "", offerExpiresAt: null }
  );
  await processWaitlist(entry.date);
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

  const venue = await VenueConfig.getSingleton();
  const table = venue.tables.id(entry.offeredTableId);
  const tableOk = table && table.isActive !== false && table.capacity >= entry.partySize;
  // The entry's own hold is ignored here; any other booking on that table blocks us
  const conflict = tableOk
    ? (
        await getBusyTableNumbers({
          date: entry.date,
          timeSlot: entry.startTime,
          endTime: entry.endTime,
          bufferMinutes: bufferMinutesOf(venue),
          excludeWaitlistId: entry._id,
        })
      ).has(String(table.tableNumber))
    : true;
  if (!tableOk || conflict) {
    await returnToQueue(entry);
    throw httpError(409, "That table is no longer available. You are still on the waitlist.");
  }

  // Create the reservation first (the hold keeps everybody else off the table), then close the offer atomically
  const reservation = await Reservation.create({
    venueName: venue.venueName,
    customerId: entry.customerId,
    customerName: entry.customerName,
    customerEmail: entry.customerEmail,
    customerPhone: entry.customerPhone,
    date: entry.date,
    timeSlot: entry.startTime,
    endTime: entry.endTime,
    partySize: entry.partySize,
    seatingArea: table.seatingArea,
    tableNumber: table.tableNumber,
    tableId: table._id,
    specialRequests: entry.specialRequests,
    status: "Confirmed", // the venue itself offered this table, so no extra approval step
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
    console.error("Confirmation QR/notification failed:", err.message)
  );
  sendOwnerNewReservationAlert(reservation).catch(() => {});
  res.status(201).json(reservation);
});

// GET /api/waitlist/venue?date=YYYY-MM-DD   (owner/admin) - people currently in the queue
exports.getVenueWaitlist = asyncHandler(async (req, res) => {
  await expireStaleOffers();
  const filter = { status: { $in: ["Waiting", "Offered"] } };
  if (req.query.date) filter.date = assertValidDate(req.query.date);
  const entries = await Waitlist.find(filter).sort({ date: 1, startTime: 1, createdAt: 1 });
  res.json(await Promise.all(entries.map(withPosition)));
});

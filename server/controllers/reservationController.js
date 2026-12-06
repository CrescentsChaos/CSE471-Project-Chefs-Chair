const Restaurant = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const {
  RESERVATION_STATUSES,
  ACTIVE_RESERVATION_STATUSES,
  MODIFIABLE_STATUSES,
  OWNER_ALLOWED_STATUSES,
} = require("../models/Reservation");
const QrCode = require("../models/QrCode");
const {
  asyncHandler,
  httpError,
  assertRestaurantOwner,
  assertEmail,
  assertCentral,
} = require("../utils/helpers");
const {
  SLOT_INTERVAL_MINUTES,
  formatMinutes,
  assertValidDate,
  parsePartySize,
  normalizeSeatingPreference,
  getRestaurantSchedule,
  computeValidatedSlot,
  slotStartMs,
  matchingTables,
  getBusyTableIds,
  hasTableConflict,
  loadDayBusy,
} = require("../utils/slots");
const { processWaitlist } = require("../services/waitlist");
const { onReservationConfirmed, attachQr } = require("../services/confirmations");
const { createNotification } = require("../services/notifications");

const CUTOFF_MS = 2 * 60 * 60 * 1000; // 2-hour modification/cancellation cutoff

// Enforce the 2-hour cutoff before the reservation's scheduled local date & startTime
function assertOutsideCutoff(dateStr, startTimeStr) {
  const startTimestamp = new Date(`${dateStr}T${startTimeStr}:00`).getTime();
  if (Number.isNaN(startTimestamp)) {
    throw httpError(400, "Invalid reservation date or time");
  }
  if (startTimestamp - Date.now() < CUTOFF_MS) {
    throw httpError(
      400,
      "Reservations cannot be modified or cancelled within 2 hours of the scheduled start time"
    );
  }
}

// Validate or auto-select the best fitting free table for a reservation slot
async function selectTableForSlot({
  restaurant,
  date,
  startTime,
  endTime,
  partySize,
  seatingPreference,
  tableId,
  excludeReservationId,
}) {
  const areaFilter = normalizeSeatingPreference(seatingPreference);
  const conflictIds = await getBusyTableIds({
    restaurantId: restaurant._id,
    date,
    startTime,
    endTime,
    excludeReservationId,
  });

  if (tableId) {
    const chosen = restaurant.tables.id(tableId);
    if (!chosen || chosen.isActive === false) {
      throw httpError(400, "Selected table is inactive or does not exist in this restaurant");
    }
    if (chosen.capacity < partySize) {
      throw httpError(400, `Table ${chosen.label} seats ${chosen.capacity}, which is too small for a party of ${partySize}`);
    }
    if (areaFilter && chosen.seatingArea !== areaFilter) {
      throw httpError(400, `Table ${chosen.label} is in ${chosen.seatingArea}, not ${areaFilter}`);
    }
    if (conflictIds.has(String(chosen._id))) {
      throw httpError(409, `Table ${chosen.label} is already booked for this time slot`);
    }
    return chosen;
  }

  const candidates = matchingTables(restaurant, partySize, areaFilter);

  if (candidates.length === 0) {
    throw httpError(400, "No active tables in this restaurant match the requested party size and seating preference");
  }

  const freeTable = candidates.find((t) => !conflictIds.has(String(t._id)));
  if (!freeTable) {
    throw httpError(409, "No matching tables are available for the selected time slot");
  }
  return freeTable;
}

// GET /api/reservations/availability?restaurantId=...&date=YYYY-MM-DD&partySize=2&seatingPreference=indoor
// availableSlots = start times with a free table; fullSlots = future start times with none (customer can join the waitlist)
exports.getAvailability = asyncHandler(async (req, res) => {
  const { restaurantId, date, partySize, seatingPreference } = req.query;
  if (!restaurantId) throw httpError(400, "restaurantId is required");
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);
  const areaFilter = normalizeSeatingPreference(seatingPreference);

  const restaurant = await Restaurant.findById(restaurantId).lean();
  if (!restaurant) throw httpError(404, "Restaurant not found");
  assertCentral(restaurant);

  const schedule = getRestaurantSchedule(restaurant);
  const base = {
    restaurantId: restaurant._id,
    date,
    partySize: parsedPartySize,
    seatingPreference: areaFilter || "any",
    slotDurationMinutes: schedule.slotDurationMinutes,
    openingHours: { open: schedule.open, close: schedule.close },
  };

  const tables = matchingTables(restaurant, parsedPartySize, areaFilter);
  if (tables.length === 0) {
    return res.json({ ...base, availableSlots: [], fullSlots: [] });
  }

  const busy = await loadDayBusy(restaurant._id, date);
  const now = Date.now();

  const availableSlots = [];
  const fullSlots = [];
  for (
    let startMin = schedule.openMinutes;
    startMin + schedule.slotDurationMinutes <= schedule.closeMinutes;
    startMin += SLOT_INTERVAL_MINUTES
  ) {
    const candidateStart = formatMinutes(startMin);
    const candidateEnd = formatMinutes(startMin + schedule.slotDurationMinutes);

    const bookedTableIds = new Set(
      busy
        .filter((b) => b.startTime < candidateEnd && b.endTime > candidateStart)
        .map((b) => b.tableId)
    );

    const freeTables = tables
      .filter((t) => !bookedTableIds.has(String(t._id)))
      .map((t) => ({
        _id: t._id,
        label: t.label,
        seatingArea: t.seatingArea,
        capacity: t.capacity,
      }));

    if (freeTables.length > 0) {
      availableSlots.push({ startTime: candidateStart, endTime: candidateEnd, availableTables: freeTables });
    } else if (slotStartMs(date, candidateStart) > now) {
      fullSlots.push({ startTime: candidateStart, endTime: candidateEnd });
    }
  }

  res.json({ ...base, availableSlots, fullSlots });
});

// POST /api/reservations   (customer)
exports.createReservation = asyncHandler(async (req, res) => {
  const {
    restaurantId,
    date,
    startTime,
    partySize,
    seatingPreference,
    tableId,
    customerName,
    customerEmail,
    customerPhone,
    specialRequests,
  } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) {
    throw httpError(400, "customerName is required");
  }
  const email = assertEmail(customerEmail);
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  assertCentral(restaurant);

  const { startTime: normalizedStart, endTime } = computeValidatedSlot(restaurant, startTime);

  const chosenTable = await selectTableForSlot({
    restaurant,
    date,
    startTime: normalizedStart,
    endTime,
    partySize: parsedPartySize,
    seatingPreference,
    tableId,
  });

  // Final verification immediately before insert to guard against double-booking
  const conflict = await hasTableConflict({
    restaurantId: restaurant._id,
    tableId: chosenTable._id,
    date,
    startTime: normalizedStart,
    endTime,
  });
  if (conflict) {
    throw httpError(409, `Table ${chosenTable.label} was just booked for this time slot`);
  }

  const reservation = await Reservation.create({
    restaurant: restaurant._id,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    date,
    startTime: normalizedStart,
    endTime,
    partySize: parsedPartySize,
    seatingPreference: chosenTable.seatingArea,
    tableId: chosenTable._id,
    tableLabel: chosenTable.label,
    specialRequests: specialRequests ? String(specialRequests).trim() : "",
    status: "Pending",
  });

  res.status(201).json(reservation);
});

// GET /api/reservations/my   (customer)
exports.getMyReservations = asyncHandler(async (req, res) => {
  const reservations = await Reservation.find({ customerId: String(req.user.id) })
    .populate("restaurant", "name location")
    .sort({ date: 1, startTime: 1 })
    .lean();
  await attachQr("reservation", reservations); // adds `qr` to Confirmed upcoming bookings
  res.json(reservations);
});

// PATCH /api/reservations/:id   (customer modifies existing Pending/Confirmed booking)
exports.updateReservation = asyncHandler(async (req, res) => {
  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  if (String(reservation.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only modify your own reservations");
  }
  if (!MODIFIABLE_STATUSES.includes(reservation.status)) {
    throw httpError(400, `Cannot modify a reservation with status ${reservation.status}`);
  }

  assertOutsideCutoff(reservation.date, reservation.startTime);

  const restaurant = await Restaurant.findById(reservation.restaurant);
  if (!restaurant) throw httpError(404, "Restaurant not found");

  const previousDate = reservation.date; // the slot being given up may help someone on the waitlist

  const nextDate = req.body.date !== undefined ? assertValidDate(req.body.date) : reservation.date;
  const nextStartRaw = req.body.startTime !== undefined ? req.body.startTime : reservation.startTime;
  const nextPartySize =
    req.body.partySize !== undefined ? parsePartySize(req.body.partySize) : reservation.partySize;
  const requestedPreference =
    req.body.seatingPreference !== undefined
      ? req.body.seatingPreference
      : reservation.seatingPreference;

  const { startTime: nextStart, endTime: nextEnd } = computeValidatedSlot(restaurant, nextStartRaw);

  let chosenTable;
  if (req.body.tableId) {
    chosenTable = await selectTableForSlot({
      restaurant,
      date: nextDate,
      startTime: nextStart,
      endTime: nextEnd,
      partySize: nextPartySize,
      seatingPreference: requestedPreference,
      tableId: req.body.tableId,
      excludeReservationId: reservation._id,
    });
  } else {
    // Keep the existing table if it still satisfies the updated booking and has no conflict
    const areaFilter = normalizeSeatingPreference(requestedPreference);
    const currentTable = restaurant.tables.id(reservation.tableId);
    const currentFits =
      currentTable &&
      currentTable.isActive !== false &&
      currentTable.capacity >= nextPartySize &&
      (!areaFilter || currentTable.seatingArea === areaFilter);

    const currentConflict = currentFits
      ? await hasTableConflict({
          restaurantId: restaurant._id,
          tableId: currentTable._id,
          date: nextDate,
          startTime: nextStart,
          endTime: nextEnd,
          excludeReservationId: reservation._id,
        })
      : true;

    if (currentFits && !currentConflict) {
      chosenTable = currentTable;
    } else {
      chosenTable = await selectTableForSlot({
        restaurant,
        date: nextDate,
        startTime: nextStart,
        endTime: nextEnd,
        partySize: nextPartySize,
        seatingPreference: requestedPreference,
        excludeReservationId: reservation._id,
      });
    }
  }

  reservation.date = nextDate;
  reservation.startTime = nextStart;
  reservation.endTime = nextEnd;
  reservation.partySize = nextPartySize;
  reservation.seatingPreference = chosenTable.seatingArea;
  reservation.tableId = chosenTable._id;
  reservation.tableLabel = chosenTable.label;

  if (req.body.customerName !== undefined) {
    if (!String(req.body.customerName).trim()) {
      throw httpError(400, "customerName cannot be empty");
    }
    reservation.customerName = String(req.body.customerName).trim();
  }
  if (req.body.customerEmail !== undefined) {
    reservation.customerEmail = assertEmail(req.body.customerEmail);
  }
  if (req.body.customerPhone !== undefined) {
    reservation.customerPhone = String(req.body.customerPhone).trim();
  }
  if (req.body.specialRequests !== undefined) {
    reservation.specialRequests = String(req.body.specialRequests).trim();
  }

  await reservation.save();
  await processWaitlist(reservation.restaurant, previousDate);
  res.json(reservation);
});

// PATCH /api/reservations/:id/cancel   (customer)
exports.cancelReservation = asyncHandler(async (req, res) => {
  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  if (String(reservation.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only cancel your own reservations");
  }
  if (!MODIFIABLE_STATUSES.includes(reservation.status)) {
    throw httpError(400, `Cannot cancel a reservation with status ${reservation.status}`);
  }

  assertOutsideCutoff(reservation.date, reservation.startTime);

  reservation.status = "Cancelled";
  await reservation.save();
  await processWaitlist(reservation.restaurant, reservation.date); // offer the freed table to the waitlist
  res.json(reservation);
});

// GET /api/reservations/restaurant/:restaurantId   (owner/admin)
exports.getRestaurantReservations = asyncHandler(async (req, res) => {
  await assertRestaurantOwner(req.params.restaurantId, req.user);

  const filter = { restaurant: req.params.restaurantId };
  if (req.query.date) {
    filter.date = assertValidDate(req.query.date);
  }
  if (req.query.status) {
    if (!RESERVATION_STATUSES.includes(req.query.status)) {
      throw httpError(400, `Invalid status filter. Must be one of: ${RESERVATION_STATUSES.join(", ")}`);
    }
    filter.status = req.query.status;
  }

  const reservations = await Reservation.find(filter)
    .sort({ date: 1, startTime: 1 })
    .lean();
  res.json(reservations);
});

// PATCH /api/reservations/:id/status   (owner/admin)
exports.updateReservationStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!OWNER_ALLOWED_STATUSES.includes(status)) {
    throw httpError(
      400,
      `status must be one of: ${OWNER_ALLOWED_STATUSES.join(", ")}`
    );
  }

  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  await assertRestaurantOwner(reservation.restaurant, req.user);

  if (reservation.status === "Cancelled") {
    throw httpError(400, "Cannot update status of a reservation cancelled by the customer");
  }

  const previousStatus = reservation.status;

  // Re-activating a declined reservation into an active state requires confirming no conflict arose
  if (
    !ACTIVE_RESERVATION_STATUSES.includes(reservation.status) &&
    ACTIVE_RESERVATION_STATUSES.includes(status)
  ) {
    const conflict = await hasTableConflict({
      restaurantId: reservation.restaurant,
      tableId: reservation.tableId,
      date: reservation.date,
      startTime: reservation.startTime,
      endTime: reservation.endTime,
      excludeReservationId: reservation._id,
    });
    if (conflict) {
      throw httpError(409, `Table ${reservation.tableLabel} is already booked for this time slot`);
    }
  }

  reservation.status = status;
  await reservation.save();

  // Confirmed -> QR code + notification + email (a failure here must not undo the confirmation)
  if (status === "Confirmed" && previousStatus !== "Confirmed") {
    await onReservationConfirmed(reservation).catch((err) =>
      console.error("Confirmation QR/email failed:", err.message)
    );
  }
  if (status === "Declined") {
    await createNotification(reservation.customerId, {
      type: "reservation-declined",
      title: "Reservation declined",
      message: `Your request for ${reservation.date} at ${reservation.startTime} was declined.`,
      data: { reservationId: String(reservation._id) },
    }).catch((err) => console.error("Notification failed:", err.message));
  }
  // Checked in by hand: its QR code must not be usable afterwards
  if (status === "Checked-In") {
    await QrCode.updateMany(
      { kind: "reservation", refId: reservation._id, used: false },
      { used: true, usedAt: new Date(), usedBy: String(req.user.id) }
    );
  }
  // The table is free again: offer it to the waitlist
  if (ACTIVE_RESERVATION_STATUSES.includes(previousStatus) && !ACTIVE_RESERVATION_STATUSES.includes(status)) {
    await processWaitlist(reservation.restaurant, reservation.date);
  }

  res.json(reservation);
});

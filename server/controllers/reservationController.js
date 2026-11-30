const Restaurant = require("../models/Restaurant");
const { SEATING_AREAS } = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const {
  RESERVATION_STATUSES,
  ACTIVE_RESERVATION_STATUSES,
  MODIFIABLE_STATUSES,
  OWNER_ALLOWED_STATUSES,
} = require("../models/Reservation");
const { asyncHandler, httpError, assertRestaurantOwner } = require("../utils/helpers");

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLOT_INTERVAL_MINUTES = 30;
const CUTOFF_MS = 2 * 60 * 60 * 1000; // 2-hour modification/cancellation cutoff

// Convert "HH:mm" into total minutes from midnight
function parseTimeMinutes(value, label = "Time") {
  if (typeof value !== "string" || !TIME_REGEX.test(value)) {
    throw httpError(400, `${label} must be in 24-hour HH:mm format`);
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

// Convert total minutes from midnight into "HH:mm"
function formatMinutes(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

// Validate "YYYY-MM-DD" as a real calendar date
function assertValidDate(dateStr) {
  if (typeof dateStr !== "string") {
    throw httpError(400, "date must be in YYYY-MM-DD format");
  }
  const match = DATE_REGEX.exec(dateStr);
  if (!match) {
    throw httpError(400, "date must be in YYYY-MM-DD format");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw httpError(400, "Invalid calendar date");
  }
  return dateStr;
}

function parsePartySize(raw) {
  const size = Number(raw);
  if (!Number.isInteger(size) || size < 1) {
    throw httpError(400, "partySize must be an integer of at least 1");
  }
  return size;
}

function normalizeSeatingPreference(seatingPreference) {
  if (!seatingPreference || seatingPreference === "any") return null;
  if (!SEATING_AREAS.includes(seatingPreference)) {
    throw httpError(
      400,
      `seatingPreference must be one of: ${SEATING_AREAS.join(", ")}, or any`
    );
  }
  return seatingPreference;
}

function getRestaurantSchedule(restaurant) {
  const open = restaurant.openingHours?.open || "10:00";
  const close = restaurant.openingHours?.close || "22:00";
  const slotDurationMinutes = restaurant.slotDurationMinutes || 90;
  const openMinutes = parseTimeMinutes(open, "Restaurant opening time");
  const closeMinutes = parseTimeMinutes(close, "Restaurant closing time");
  if (openMinutes >= closeMinutes) {
    throw httpError(400, "Restaurant opening hours are invalid");
  }
  return { open, close, openMinutes, closeMinutes, slotDurationMinutes };
}

function computeValidatedSlot(restaurant, startTime) {
  const schedule = getRestaurantSchedule(restaurant);
  const startMinutes = parseTimeMinutes(startTime, "startTime");
  const endMinutes = startMinutes + schedule.slotDurationMinutes;

  if (startMinutes < schedule.openMinutes || endMinutes > schedule.closeMinutes) {
    throw httpError(
      400,
      `Selected time must allow a ${schedule.slotDurationMinutes}-minute dining slot within opening hours (${schedule.open} - ${schedule.close})`
    );
  }

  return {
    startTime: formatMinutes(startMinutes),
    endTime: formatMinutes(endMinutes),
    schedule,
  };
}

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

async function hasTableConflict({ restaurantId, tableId, date, startTime, endTime, excludeReservationId }) {
  const query = {
    restaurant: restaurantId,
    tableId,
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }
  return Boolean(await Reservation.exists(query));
}

async function getConflictingTableIds({ restaurantId, date, startTime, endTime, excludeReservationId }) {
  const query = {
    restaurant: restaurantId,
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }
  const overlapping = await Reservation.find(query).select("tableId").lean();
  return new Set(overlapping.map((r) => String(r.tableId)));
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
  const conflictIds = await getConflictingTableIds({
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

  const matchingTables = restaurant.tables
    .filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= partySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
    .sort((a, b) => a.capacity - b.capacity || a.label.localeCompare(b.label));

  if (matchingTables.length === 0) {
    throw httpError(400, "No active tables in this restaurant match the requested party size and seating preference");
  }

  const freeTable = matchingTables.find((t) => !conflictIds.has(String(t._id)));
  if (!freeTable) {
    throw httpError(409, "No matching tables are available for the selected time slot");
  }
  return freeTable;
}

// GET /api/reservations/availability?restaurantId=...&date=YYYY-MM-DD&partySize=2&seatingPreference=indoor
exports.getAvailability = asyncHandler(async (req, res) => {
  const { restaurantId, date, partySize, seatingPreference } = req.query;
  if (!restaurantId) throw httpError(400, "restaurantId is required");
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);
  const areaFilter = normalizeSeatingPreference(seatingPreference);

  const restaurant = await Restaurant.findById(restaurantId).lean();
  if (!restaurant) throw httpError(404, "Restaurant not found");

  const schedule = getRestaurantSchedule(restaurant);
  const matchingTables = (restaurant.tables || [])
    .filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= parsedPartySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
    .sort((a, b) => a.capacity - b.capacity || a.label.localeCompare(b.label));

  if (matchingTables.length === 0) {
    return res.json({
      restaurantId: restaurant._id,
      date,
      partySize: parsedPartySize,
      seatingPreference: areaFilter || "any",
      slotDurationMinutes: schedule.slotDurationMinutes,
      openingHours: { open: schedule.open, close: schedule.close },
      availableSlots: [],
    });
  }

  const activeReservations = await Reservation.find({
    restaurant: restaurant._id,
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  })
    .select("tableId startTime endTime")
    .lean();

  const availableSlots = [];
  for (
    let startMin = schedule.openMinutes;
    startMin + schedule.slotDurationMinutes <= schedule.closeMinutes;
    startMin += SLOT_INTERVAL_MINUTES
  ) {
    const candidateStart = formatMinutes(startMin);
    const candidateEnd = formatMinutes(startMin + schedule.slotDurationMinutes);

    const bookedTableIds = new Set(
      activeReservations
        .filter((r) => r.startTime < candidateEnd && r.endTime > candidateStart)
        .map((r) => String(r.tableId))
    );

    const freeTables = matchingTables
      .filter((t) => !bookedTableIds.has(String(t._id)))
      .map((t) => ({
        _id: t._id,
        label: t.label,
        seatingArea: t.seatingArea,
        capacity: t.capacity,
      }));

    if (freeTables.length > 0) {
      availableSlots.push({
        startTime: candidateStart,
        endTime: candidateEnd,
        availableTables: freeTables,
      });
    }
  }

  res.json({
    restaurantId: restaurant._id,
    date,
    partySize: parsedPartySize,
    seatingPreference: areaFilter || "any",
    slotDurationMinutes: schedule.slotDurationMinutes,
    openingHours: { open: schedule.open, close: schedule.close },
    availableSlots,
  });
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
    customerPhone,
    specialRequests,
  } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) {
    throw httpError(400, "customerName is required");
  }
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");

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
  if (req.body.customerPhone !== undefined) {
    reservation.customerPhone = String(req.body.customerPhone).trim();
  }
  if (req.body.specialRequests !== undefined) {
    reservation.specialRequests = String(req.body.specialRequests).trim();
  }

  await reservation.save();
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
  res.json(reservation);
});

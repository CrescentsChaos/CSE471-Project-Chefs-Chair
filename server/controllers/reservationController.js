const VenueConfig = require("../models/VenueConfig");
const { SEATING_AREAS, TIME_REGEX } = require("../models/VenueConfig");
const Reservation = require("../models/Reservation");
const {
  RESERVATION_STATUSES,
  ACTIVE_RESERVATION_STATUSES,
  MODIFIABLE_STATUSES,
  OWNER_ALLOWED_STATUSES,
} = require("../models/Reservation");
const QrCode = require("../models/QrCode");
const { asyncHandler, httpError, assertEmail } = require("../utils/helpers");
const { findQr } = require("../utils/qr");
const {
  onReservationConfirmed,
  attachQr,
  sendReservationEmail,
  sendOwnerNewReservationAlert,
} = require("../services/confirmations");
const { createNotification } = require("../services/notifications");
const { loadHolds, slotStartMs } = require("../utils/slots");
const { OFFER_MINUTES, processWaitlist, processAllDates } = require("../services/waitlist");

const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const CUTOFF_MS = 2 * 60 * 60 * 1000; // 2-hour modification/cancellation cutoff

function parseTimeMinutes(value, label = "Time") {
  if (typeof value !== "string" || !TIME_REGEX.test(value)) {
    throw httpError(400, `${label} must be in 24-hour HH:mm format`);
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function formatMinutes(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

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

function normalizeSeatingArea(rawArea) {
  if (!rawArea || rawArea === "any") return null;
  if (!SEATING_AREAS.includes(rawArea)) {
    throw httpError(
      400,
      `seatingArea must be one of: ${SEATING_AREAS.join(", ")}, or any`
    );
  }
  return rawArea;
}

function normalizeStatusInput(status) {
  if (!status) return status;
  const trimmed = String(status).trim();
  const map = {
    "checked-in": "CheckedIn",
    checkedin: "CheckedIn",
    "no-show": "NoShow",
    noshow: "NoShow",
    pending: "Pending",
    confirmed: "Confirmed",
    declined: "Declined",
    cancelled: "Cancelled",
    completed: "Completed",
  };
  return map[trimmed.toLowerCase()] || trimmed;
}

function getVenueSchedule(venue) {
  const openTime = venue.openingHours?.openTime || "10:00";
  const closeTime = venue.openingHours?.closeTime || "22:00";
  const slotDurationMinutes = venue.openingHours?.slotDurationMinutes ?? 30;
  const reservationDurationMinutes = venue.openingHours?.reservationDurationMinutes ?? 90;

  const openMinutes = parseTimeMinutes(openTime, "Opening time");
  const closeMinutes = parseTimeMinutes(closeTime, "Closing time");
  if (openMinutes >= closeMinutes) {
    throw httpError(400, "Venue opening hours are invalid");
  }

  return {
    openTime,
    closeTime,
    openMinutes,
    closeMinutes,
    slotDurationMinutes,
    reservationDurationMinutes,
  };
}

function computeValidatedSlot(venue, timeSlot) {
  const schedule = getVenueSchedule(venue);
  const startMinutes = parseTimeMinutes(timeSlot, "timeSlot");
  const endMinutes = startMinutes + schedule.reservationDurationMinutes;

  if (startMinutes < schedule.openMinutes || endMinutes > schedule.closeMinutes) {
    throw httpError(
      400,
      `Selected time must allow a ${schedule.reservationDurationMinutes}-minute reservation within opening hours (${schedule.openTime} - ${schedule.closeTime})`
    );
  }

  return {
    timeSlot: formatMinutes(startMinutes),
    endTime: formatMinutes(endMinutes),
    schedule,
  };
}

function assertOutsideCutoff(dateStr, timeSlotStr) {
  const startTimestamp = new Date(`${dateStr}T${timeSlotStr}:00`).getTime();
  if (Number.isNaN(startTimestamp)) {
    throw httpError(400, "Invalid reservation date or time");
  }
  if (startTimestamp - Date.now() < CUTOFF_MS) {
    throw httpError(
      400,
      "Reservations cannot be modified within 2 hours of the scheduled start time"
    );
  }
}

// Existing reservation [resStart, resEnd) blocks the table from (resStart - buffer) to (resEnd + buffer)
function reservationsOverlapWithBuffer(reservation, reqStartMin, reqEndMin, bufferMinutes) {
  const resStartMin = parseTimeMinutes(reservation.timeSlot, "Reservation start time");
  const resEndMin = parseTimeMinutes(reservation.endTime, "Reservation end time");
  return (
    resStartMin - bufferMinutes < reqEndMin &&
    resEndMin + bufferMinutes > reqStartMin
  );
}

async function hasTableConflict({
  tableNumber,
  date,
  timeSlot,
  endTime,
  bufferMinutes = 0,
  excludeReservationId,
}) {
  const reqStartMin = parseTimeMinutes(timeSlot, "timeSlot");
  const reqEndMin = parseTimeMinutes(endTime, "endTime");
  const query = {
    date,
    tableNumber,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }
  const activeForTable = await Reservation.find(query).select("timeSlot endTime").lean();
  // a table held for a waitlisted customer counts as taken
  const holds = (await loadHolds(date)).filter((h) => h.tableNumber === String(tableNumber));
  return [...activeForTable, ...holds].some((r) =>
    reservationsOverlapWithBuffer(r, reqStartMin, reqEndMin, bufferMinutes)
  );
}

async function getConflictingTableNumbers({
  date,
  timeSlot,
  endTime,
  bufferMinutes = 0,
  excludeReservationId,
}) {
  const reqStartMin = parseTimeMinutes(timeSlot, "timeSlot");
  const reqEndMin = parseTimeMinutes(endTime, "endTime");
  const query = {
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  };
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }
  const activeReservations = await Reservation.find(query)
    .select("tableNumber timeSlot endTime")
    .lean();
  const holds = await loadHolds(date); // tables held for waitlisted customers
  return new Set(
    [...activeReservations, ...holds]
      .filter((r) => reservationsOverlapWithBuffer(r, reqStartMin, reqEndMin, bufferMinutes))
      .map((r) => String(r.tableNumber))
  );
}

function sortTablesByFit(tables) {
  return [...tables].sort(
    (a, b) => a.capacity - b.capacity || a.tableNumber.localeCompare(b.tableNumber)
  );
}

// Validate a specifically chosen table or auto-select the best fitting free table globally in Chef's Chair
async function selectTableForSlot({
  venue,
  date,
  timeSlot,
  endTime,
  partySize,
  seatingArea,
  tableNumber,
  tableId,
  excludeReservationId,
}) {
  const areaFilter = normalizeSeatingArea(seatingArea);
  const bufferMinutes = venue.openingHours?.slotDurationMinutes ?? 30;
  const conflictNumbers = await getConflictingTableNumbers({
    date,
    timeSlot,
    endTime,
    bufferMinutes,
    excludeReservationId,
  });

  if (tableNumber || tableId) {
    const chosen = tableId
      ? venue.tables.id(tableId)
      : venue.tables.find((t) => t.tableNumber === String(tableNumber).trim());

    if (!chosen || chosen.isActive === false) {
      throw httpError(400, "Selected table is inactive or does not exist at Chef's Chair");
    }
    if (chosen.capacity < partySize) {
      throw httpError(
        400,
        `Table ${chosen.tableNumber} seats ${chosen.capacity}, which is too small for a party of ${partySize}`
      );
    }
    if (areaFilter && chosen.seatingArea !== areaFilter) {
      throw httpError(
        400,
        `Table ${chosen.tableNumber} is in ${chosen.seatingArea}, not ${areaFilter}`
      );
    }
    if (conflictNumbers.has(String(chosen.tableNumber))) {
      throw httpError(
        409,
        `Table ${chosen.tableNumber} is already booked for this time slot`
      );
    }
    return chosen;
  }

  const matchingTables = sortTablesByFit(
    (venue.tables || []).filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= partySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
  );

  if (matchingTables.length === 0) {
    throw httpError(
      400,
      "No active tables at Chef's Chair match the requested party size and seating area"
    );
  }

  const freeTable = matchingTables.find((t) => !conflictNumbers.has(String(t.tableNumber)));
  if (!freeTable) {
    throw httpError(409, "No matching tables are available for the selected time slot");
  }
  return freeTable;
}

// GET /api/reservations/venue   (also mounted at GET /api/venue)
exports.getVenueConfig = asyncHandler(async (req, res) => {
  const venue = await VenueConfig.getSingleton();
  res.json(venue);
});

// PUT /api/reservations/venue   (owner/admin)
exports.updateVenueConfig = asyncHandler(async (req, res) => {
  const venue = await VenueConfig.getSingleton();
  const { venueName, openingHours, tables } = req.body;

  if (venueName !== undefined) {
    if (!String(venueName).trim()) {
      throw httpError(400, "venueName cannot be empty");
    }
    venue.venueName = String(venueName).trim();
  }

  if (openingHours !== undefined) {
    if (typeof openingHours !== "object" || openingHours === null || Array.isArray(openingHours)) {
      throw httpError(400, "openingHours must be an object");
    }

    const nextOpenTime =
      openingHours.openTime ?? openingHours.open ?? venue.openingHours?.openTime ?? "10:00";
    const nextCloseTime =
      openingHours.closeTime ?? openingHours.close ?? venue.openingHours?.closeTime ?? "22:00";
    const nextSlotDuration =
      openingHours.slotDurationMinutes !== undefined
        ? Number(openingHours.slotDurationMinutes)
        : venue.openingHours?.slotDurationMinutes ?? 30;
    const nextReservationDuration =
      openingHours.reservationDurationMinutes !== undefined
        ? Number(openingHours.reservationDurationMinutes)
        : venue.openingHours?.reservationDurationMinutes ?? 90;

    const openMin = parseTimeMinutes(nextOpenTime, "openTime");
    const closeMin = parseTimeMinutes(nextCloseTime, "closeTime");
    if (openMin >= closeMin) {
      throw httpError(400, "Opening time must be earlier than closing time");
    }
    if (!Number.isFinite(nextSlotDuration) || nextSlotDuration < 0) {
      throw httpError(400, "slotDurationMinutes must be 0 or greater");
    }
    if (!Number.isFinite(nextReservationDuration) || nextReservationDuration < 30) {
      throw httpError(400, "reservationDurationMinutes must be at least 30");
    }

    venue.openingHours = {
      openTime: nextOpenTime,
      closeTime: nextCloseTime,
      slotDurationMinutes: nextSlotDuration,
      reservationDurationMinutes: nextReservationDuration,
    };
  }

  if (tables !== undefined) {
    if (!Array.isArray(tables)) {
      throw httpError(400, "tables must be an array");
    }

    const seenNumbers = new Set();
    venue.tables = tables.map((t) => {
      const tableNumber = String(t.tableNumber ?? t.label ?? "").trim();
      if (!tableNumber) {
        throw httpError(400, "Each table must have a tableNumber");
      }
      const key = tableNumber.toLowerCase();
      if (seenNumbers.has(key)) {
        throw httpError(400, `Duplicate tableNumber "${tableNumber}" is not allowed`);
      }
      seenNumbers.add(key);

      return {
        ...(t._id ? { _id: t._id } : {}),
        tableNumber,
        capacity: Number(t.capacity),
        seatingArea: t.seatingArea,
        isActive: t.isActive === undefined ? true : Boolean(t.isActive),
      };
    });
  }

  await venue.save();
  await processAllDates(); // new / re-enabled tables may fit someone on the waitlist
  res.json(venue);
});

// GET /api/reservations/availability?date=YYYY-MM-DD&partySize=2&seatingArea=indoor
exports.getAvailability = asyncHandler(async (req, res) => {
  const { date, partySize } = req.query;
  const rawArea = req.query.seatingArea ?? req.query.seatingPreference;

  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);
  const areaFilter = normalizeSeatingArea(rawArea);

  const venue = await VenueConfig.getSingleton();
  const schedule = getVenueSchedule(venue);

  const matchingTables = sortTablesByFit(
    (venue.tables || []).filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= parsedPartySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
  );

  if (matchingTables.length === 0) {
    return res.json({
      venueName: venue.venueName,
      date,
      partySize: parsedPartySize,
      seatingArea: areaFilter || "any",
      openingHours: {
        openTime: schedule.openTime,
        closeTime: schedule.closeTime,
        slotDurationMinutes: schedule.slotDurationMinutes,
        reservationDurationMinutes: schedule.reservationDurationMinutes,
      },
      availableSlots: [],
      fullSlots: [],
      waitlistOfferMinutes: OFFER_MINUTES,
    });
  }

  const activeReservations = await Reservation.find({
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  })
    .select("tableNumber timeSlot endTime")
    .lean();
  const bookedBlocks = [...activeReservations, ...(await loadHolds(date))];

  const availableSlots = [];
  const fullSlots = []; // slots that match but have no free table: the customer can join the waitlist
  const stepMinutes = schedule.reservationDurationMinutes + schedule.slotDurationMinutes;
  for (
    let startMin = schedule.openMinutes;
    startMin + schedule.reservationDurationMinutes <= schedule.closeMinutes;
    startMin += stepMinutes
  ) {
    const endMin = startMin + schedule.reservationDurationMinutes;
    const candidateStart = formatMinutes(startMin);
    const candidateEnd = formatMinutes(endMin);

    const bookedNumbers = new Set(
      bookedBlocks
        .filter((r) =>
          reservationsOverlapWithBuffer(r, startMin, endMin, schedule.slotDurationMinutes)
        )
        .map((r) => String(r.tableNumber))
    );

    const availableTables = matchingTables
      .filter((t) => !bookedNumbers.has(String(t.tableNumber)))
      .map((t) => ({
        _id: t._id,
        tableNumber: t.tableNumber,
        seatingArea: t.seatingArea,
        capacity: t.capacity,
      }));

    if (availableTables.length > 0) {
      availableSlots.push({
        timeSlot: candidateStart,
        endTime: candidateEnd,
        availableTables,
      });
    } else if (slotStartMs(date, candidateStart) > Date.now()) {
      fullSlots.push({ timeSlot: candidateStart, endTime: candidateEnd });
    }
  }

  res.json({
    venueName: venue.venueName,
    date,
    partySize: parsedPartySize,
    seatingArea: areaFilter || "any",
    openingHours: {
      openTime: schedule.openTime,
      closeTime: schedule.closeTime,
      slotDurationMinutes: schedule.slotDurationMinutes,
      reservationDurationMinutes: schedule.reservationDurationMinutes,
    },
    availableSlots,
    fullSlots,
    waitlistOfferMinutes: OFFER_MINUTES,
  });
});

// POST /api/reservations   (customer books directly at Chef's Chair)
exports.createReservation = asyncHandler(async (req, res) => {
  const {
    date,
    partySize,
    tableNumber,
    tableId,
    customerName,
    customerEmail,
    customerPhone,
    specialRequests,
  } = req.body;
  const rawTimeSlot = req.body.timeSlot ?? req.body.startTime;
  const rawSeatingArea = req.body.seatingArea ?? req.body.seatingPreference;

  if (!customerName || !String(customerName).trim()) {
    throw httpError(400, "customerName is required");
  }
  const normalizedEmail =
    customerEmail && String(customerEmail).trim() ? assertEmail(customerEmail) : "";
  assertValidDate(date);
  const parsedPartySize = parsePartySize(partySize);

  const venue = await VenueConfig.getSingleton();
  const { timeSlot: normalizedSlot, endTime } = computeValidatedSlot(venue, rawTimeSlot);

  const chosenTable = await selectTableForSlot({
    venue,
    date,
    timeSlot: normalizedSlot,
    endTime,
    partySize: parsedPartySize,
    seatingArea: rawSeatingArea,
    tableNumber,
    tableId,
  });

  // Final check immediately before insert to prevent global double-booking
  const conflict = await hasTableConflict({
    tableNumber: chosenTable.tableNumber,
    date,
    timeSlot: normalizedSlot,
    endTime,
    bufferMinutes: venue.openingHours?.slotDurationMinutes ?? 30,
  });
  if (conflict) {
    throw httpError(
      409,
      `Table ${chosenTable.tableNumber} was just booked for this time slot`
    );
  }

  const reservation = await Reservation.create({
    venueName: venue.venueName,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: normalizedEmail,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    date,
    timeSlot: normalizedSlot,
    endTime,
    partySize: parsedPartySize,
    seatingArea: chosenTable.seatingArea,
    tableNumber: chosenTable.tableNumber,
    tableId: chosenTable._id,
    specialRequests: specialRequests ? String(specialRequests).trim() : "",
    status: "Pending",
  });

  sendReservationEmail(reservation, {
    headline: "Reservation Request Received",
    note: `We received your table booking request at ${venue.venueName}. You will get your QR code once confirmed.`,
  }).catch(() => {});
  sendOwnerNewReservationAlert(reservation).catch(() => {});

  res.status(201).json(reservation);
});

// GET /api/reservations   (global list; customers see their own, owners/admins see all with filters)
exports.listReservations = asyncHandler(async (req, res) => {
  const filter = {};

  if (!["owner", "admin"].includes(req.user.role)) {
    filter.customerId = String(req.user.id);
  }

  if (req.query.date) {
    filter.date = assertValidDate(req.query.date);
  }

  if (req.query.status && req.query.status !== "All") {
    const normalized = normalizeStatusInput(req.query.status);
    if (!RESERVATION_STATUSES.includes(normalized)) {
      throw httpError(
        400,
        `Invalid status filter. Must be one of: ${RESERVATION_STATUSES.join(", ")}`
      );
    }
    filter.status = normalized;
  }

  if (req.query.customerEmail) {
    filter.customerEmail = String(req.query.customerEmail).trim().toLowerCase();
  }

  if (req.query.customerPhone) {
    filter.customerPhone = String(req.query.customerPhone).trim();
  }

  const reservations = await Reservation.find(filter)
    .sort({ date: 1, timeSlot: 1 })
    .lean();
  await attachQr("reservation", reservations); // adds `qr` to Confirmed upcoming bookings
  res.json(reservations);
});

// PATCH /api/reservations/:id   (customer modify (2-hour cutoff) or cancel (any time))
exports.updateReservation = asyncHandler(async (req, res) => {
  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  if (String(reservation.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only modify your own reservations");
  }
  if (!MODIFIABLE_STATUSES.includes(reservation.status)) {
    throw httpError(400, `Cannot modify a reservation with status ${reservation.status}`);
  }

  // Support cancelling directly via PATCH /api/reservations/:id (cancelling is always allowed)
  const requestedStatus = normalizeStatusInput(req.body.status);
  if (req.body.action === "cancel" || requestedStatus === "Cancelled") {
    reservation.status = "Cancelled";
    await reservation.save();
    await processWaitlist(reservation.date); // the table is free again: offer it to the waitlist
    sendReservationEmail(reservation, {
      headline: "Reservation Cancelled",
      note: "Your reservation at Chef's Chair has been cancelled.",
    }).catch(() => {});
    return res.json(reservation);
  }

  assertOutsideCutoff(reservation.date, reservation.timeSlot); // changing a booking still needs 2 hours notice

  const venue = await VenueConfig.getSingleton();

  const nextDate = req.body.date !== undefined ? assertValidDate(req.body.date) : reservation.date;
  const nextSlotRaw = req.body.timeSlot ?? req.body.startTime ?? reservation.timeSlot;
  const nextPartySize =
    req.body.partySize !== undefined ? parsePartySize(req.body.partySize) : reservation.partySize;
  const nextSeatingArea =
    req.body.seatingArea ?? req.body.seatingPreference ?? reservation.seatingArea;

  const { timeSlot: nextTimeSlot, endTime: nextEndTime } = computeValidatedSlot(venue, nextSlotRaw);

  let chosenTable;
  if (req.body.tableNumber || req.body.tableId) {
    chosenTable = await selectTableForSlot({
      venue,
      date: nextDate,
      timeSlot: nextTimeSlot,
      endTime: nextEndTime,
      partySize: nextPartySize,
      seatingArea: nextSeatingArea,
      tableNumber: req.body.tableNumber,
      tableId: req.body.tableId,
      excludeReservationId: reservation._id,
    });
  } else {
    const areaFilter = normalizeSeatingArea(nextSeatingArea);
    const currentTable =
      (reservation.tableId && venue.tables.id(reservation.tableId)) ||
      venue.tables.find((t) => t.tableNumber === reservation.tableNumber);

    const currentFits =
      currentTable &&
      currentTable.isActive !== false &&
      currentTable.capacity >= nextPartySize &&
      (!areaFilter || currentTable.seatingArea === areaFilter);

    const currentConflict = currentFits
      ? await hasTableConflict({
          tableNumber: currentTable.tableNumber,
          date: nextDate,
          timeSlot: nextTimeSlot,
          endTime: nextEndTime,
          bufferMinutes: venue.openingHours?.slotDurationMinutes ?? 30,
          excludeReservationId: reservation._id,
        })
      : true;

    if (currentFits && !currentConflict) {
      chosenTable = currentTable;
    } else {
      chosenTable = await selectTableForSlot({
        venue,
        date: nextDate,
        timeSlot: nextTimeSlot,
        endTime: nextEndTime,
        partySize: nextPartySize,
        seatingArea: nextSeatingArea,
        excludeReservationId: reservation._id,
      });
    }
  }

  const oldDate = reservation.date;
  reservation.date = nextDate;
  reservation.timeSlot = nextTimeSlot;
  reservation.endTime = nextEndTime;
  reservation.partySize = nextPartySize;
  reservation.seatingArea = chosenTable.seatingArea;
  reservation.tableNumber = chosenTable.tableNumber;
  reservation.tableId = chosenTable._id;

  if (req.body.customerName !== undefined) {
    if (!String(req.body.customerName).trim()) {
      throw httpError(400, "customerName cannot be empty");
    }
    reservation.customerName = String(req.body.customerName).trim();
  }
  if (req.body.customerEmail !== undefined) {
    reservation.customerEmail = String(req.body.customerEmail).trim()
      ? assertEmail(req.body.customerEmail)
      : "";
  }
  if (req.body.customerPhone !== undefined) {
    reservation.customerPhone = String(req.body.customerPhone).trim();
  }
  if (req.body.specialRequests !== undefined) {
    reservation.specialRequests = String(req.body.specialRequests).trim();
  }

  await reservation.save();
  await processWaitlist(oldDate); // the old time / table may be free now
  const existingQr = await findQr("reservation", reservation._id).catch(() => null);
  sendReservationEmail(reservation, {
    qr: existingQr,
    headline: "Reservation Updated",
    note: "Your reservation details have been updated.",
  }).catch(() => {});
  res.json(reservation);
});

// PATCH /api/reservations/:id/cancel   (customer cancel alias)
exports.cancelReservation = asyncHandler(async (req, res) => {
  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  if (String(reservation.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only cancel your own reservations");
  }
  if (!MODIFIABLE_STATUSES.includes(reservation.status)) {
    throw httpError(400, `Cannot cancel a reservation with status ${reservation.status}`);
  }

  // No time limit: customers can cancel freely, which also moves the waitlist forward
  reservation.status = "Cancelled";
  await reservation.save();
  await processWaitlist(reservation.date); // the table is free again
  sendReservationEmail(reservation, {
    headline: "Reservation Cancelled",
    note: "Your reservation at Chef's Chair has been cancelled.",
  }).catch(() => {});
  res.json(reservation);
});

// PATCH /api/reservations/:id/status   (owner/admin confirm, decline, check-in, complete, no-show)
exports.updateReservationStatus = asyncHandler(async (req, res) => {
  const nextStatus = normalizeStatusInput(req.body.status);
  if (!OWNER_ALLOWED_STATUSES.includes(nextStatus)) {
    throw httpError(
      400,
      `status must be one of: ${OWNER_ALLOWED_STATUSES.join(", ")}`
    );
  }

  const reservation = await Reservation.findById(req.params.id);
  if (!reservation) throw httpError(404, "Reservation not found");

  if (reservation.status === "Cancelled") {
    throw httpError(400, "Cannot update status of a reservation cancelled by the customer");
  }

  const previousStatus = reservation.status;

  if (
    !ACTIVE_RESERVATION_STATUSES.includes(previousStatus) &&
    ACTIVE_RESERVATION_STATUSES.includes(nextStatus)
  ) {
    const venue = await VenueConfig.getSingleton();
    const conflict = await hasTableConflict({
      tableNumber: reservation.tableNumber,
      date: reservation.date,
      timeSlot: reservation.timeSlot,
      endTime: reservation.endTime,
      bufferMinutes: venue.openingHours?.slotDurationMinutes ?? 30,
      excludeReservationId: reservation._id,
    });
    if (conflict) {
      throw httpError(
        409,
        `Table ${reservation.tableNumber} is already booked for this time slot`
      );
    }
  }

  reservation.status = nextStatus;
  await reservation.save();

  // Confirmed -> QR code + notification (a failure here must not undo the confirmation)
  if (nextStatus === "Confirmed" && previousStatus !== "Confirmed") {
    await onReservationConfirmed(reservation).catch((err) =>
      console.error("Confirmation QR/notification failed:", err.message)
    );
  }
  if (nextStatus === "Declined") {
    await createNotification(reservation.customerId, {
      type: "reservation-declined",
      title: "Reservation declined",
      message: `Your request for ${reservation.date} at ${reservation.timeSlot} was declined.`,
      data: { reservationId: String(reservation._id) },
    }).catch((err) => console.error("Notification failed:", err.message));
  }
  if (nextStatus !== "Confirmed") {
    const existingQr = await findQr("reservation", reservation._id).catch(() => null);
    sendReservationEmail(reservation, {
      qr: existingQr,
      headline: `Reservation ${nextStatus}`,
      note: `Your reservation status is now ${nextStatus}.`,
    }).catch(() => {});
  }
  // Declined / no-show / completed: the table is free again for the waitlist
  if (
    ACTIVE_RESERVATION_STATUSES.includes(previousStatus) &&
    !ACTIVE_RESERVATION_STATUSES.includes(nextStatus)
  ) {
    await processWaitlist(reservation.date);
  }
  // Checked in by hand: its QR code must not be usable afterwards
  if (nextStatus === "CheckedIn") {
    await QrCode.updateMany(
      { kind: "reservation", refId: reservation._id, used: false },
      { used: true, usedAt: new Date(), usedBy: String(req.user.id) }
    );
  }

  res.json(reservation);
});

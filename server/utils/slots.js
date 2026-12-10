// Slot / table helpers shared by the reservation controller and the waitlist.
// Everything here works on the Chef's Chair venue (VenueConfig tables) and on Reservation's
// timeSlot / endTime / tableNumber fields, the same data the booking form uses.
const { SEATING_AREAS } = require("../models/VenueConfig");
const Reservation = require("../models/Reservation");
const { ACTIVE_RESERVATION_STATUSES } = require("../models/Reservation");
const Waitlist = require("../models/Waitlist");
const { httpError } = require("./helpers");

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLOT_INTERVAL_MINUTES = 30;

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

// Opening hours and dining window of the venue
function getVenueSchedule(venue) {
  const openTime = venue.openingHours?.openTime || "10:00";
  const closeTime = venue.openingHours?.closeTime || "22:00";
  const reservationDurationMinutes = venue.openingHours?.reservationDurationMinutes ?? 90;
  const openMinutes = parseTimeMinutes(openTime, "Opening time");
  const closeMinutes = parseTimeMinutes(closeTime, "Closing time");
  if (openMinutes >= closeMinutes) {
    throw httpError(400, "Venue opening hours are invalid");
  }
  return { openTime, closeTime, openMinutes, closeMinutes, reservationDurationMinutes };
}

// Gap kept between two bookings on the same table (same value the booking form uses)
function bufferMinutesOf(venue) {
  return venue.openingHours?.slotDurationMinutes ?? 30;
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

  return { timeSlot: formatMinutes(startMinutes), endTime: formatMinutes(endMinutes) };
}

// Local calendar date as YYYY-MM-DD (same local-time convention as the rest of the app)
function todayLocal() {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

// Start of a slot as a timestamp (local time)
function slotStartMs(date, startTime) {
  return new Date(`${date}T${startTime}:00`).getTime();
}

// Active tables that fit the party (and seating area, if any), smallest first
function matchingTables(venue, partySize, areaFilter) {
  return (venue.tables || [])
    .filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= partySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
    .sort((a, b) => a.capacity - b.capacity || a.tableNumber.localeCompare(b.tableNumber));
}

// An existing block [start, end) keeps its table busy from (start - buffer) to (end + buffer)
function blockOverlaps(block, reqStartMin, reqEndMin, bufferMinutes) {
  const start = parseTimeMinutes(block.timeSlot, "Start time");
  const end = parseTimeMinutes(block.endTime, "End time");
  return start - bufferMinutes < reqEndMin && end + bufferMinutes > reqStartMin;
}

// A table offered to a waitlisted customer is held (blocked for everyone else) until the offer expires.
// Returns those holds shaped like reservations: [{ tableNumber, timeSlot, endTime }]
async function loadHolds(date, excludeWaitlistId) {
  const query = { date, status: "Offered", offerExpiresAt: { $gt: new Date() } };
  if (excludeWaitlistId) query._id = { $ne: excludeWaitlistId };
  const holds = await Waitlist.find(query).select("offeredTableLabel startTime endTime").lean();
  return holds.map((h) => ({ tableNumber: String(h.offeredTableLabel), timeSlot: h.startTime, endTime: h.endTime }));
}

// Table numbers that are taken during [timeSlot, endTime): active reservations + live waitlist holds
async function getBusyTableNumbers({ date, timeSlot, endTime, bufferMinutes = 0, excludeWaitlistId }) {
  const [reservations, holds] = await Promise.all([
    Reservation.find({ date, status: { $in: ACTIVE_RESERVATION_STATUSES } })
      .select("tableNumber timeSlot endTime")
      .lean(),
    loadHolds(date, excludeWaitlistId),
  ]);
  const reqStart = parseTimeMinutes(timeSlot, "timeSlot");
  const reqEnd = parseTimeMinutes(endTime, "endTime");
  return new Set(
    [...reservations, ...holds]
      .filter((b) => blockOverlaps(b, reqStart, reqEnd, bufferMinutes))
      .map((b) => String(b.tableNumber))
  );
}

// First free table (smallest that fits) for a slot, or null.
// slot = { date, timeSlot, endTime, partySize, seatingArea }
async function findFreeTable(venue, slot, excludeWaitlistId) {
  const area = normalizeSeatingPreference(slot.seatingArea);
  const candidates = matchingTables(venue, slot.partySize, area);
  if (candidates.length === 0) return null;
  const busy = await getBusyTableNumbers({
    date: slot.date,
    timeSlot: slot.timeSlot,
    endTime: slot.endTime,
    bufferMinutes: bufferMinutesOf(venue),
    excludeWaitlistId,
  });
  return candidates.find((t) => !busy.has(String(t.tableNumber))) || null;
}

module.exports = {
  TIME_REGEX,
  SLOT_INTERVAL_MINUTES,
  parseTimeMinutes,
  formatMinutes,
  assertValidDate,
  parsePartySize,
  normalizeSeatingPreference,
  getVenueSchedule,
  bufferMinutesOf,
  computeValidatedSlot,
  todayLocal,
  slotStartMs,
  matchingTables,
  blockOverlaps,
  loadHolds,
  getBusyTableNumbers,
  findFreeTable,
};

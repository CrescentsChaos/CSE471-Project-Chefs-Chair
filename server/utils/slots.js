// Slot / table helpers shared by the reservation controller and the waitlist service.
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
function matchingTables(restaurant, partySize, areaFilter) {
  return (restaurant.tables || [])
    .filter(
      (t) =>
        t.isActive !== false &&
        t.capacity >= partySize &&
        (!areaFilter || t.seatingArea === areaFilter)
    )
    .sort((a, b) => a.capacity - b.capacity || a.label.localeCompare(b.label));
}

// A table offered to a waitlisted customer is held (blocked for everyone else) until the offer expires.
// Table ids that are taken during [startTime, endTime): active reservations + live waitlist holds.
async function getBusyTableIds({
  restaurantId,
  date,
  startTime,
  endTime,
  excludeReservationId,
  excludeWaitlistId,
}) {
  const overlap = { startTime: { $lt: endTime }, endTime: { $gt: startTime } };
  const reservationQuery = {
    restaurant: restaurantId,
    date,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    ...overlap,
  };
  if (excludeReservationId) reservationQuery._id = { $ne: excludeReservationId };

  const holdQuery = {
    restaurant: restaurantId,
    date,
    status: "Offered",
    offerExpiresAt: { $gt: new Date() },
    ...overlap,
  };
  if (excludeWaitlistId) holdQuery._id = { $ne: excludeWaitlistId };

  const [reservations, holds] = await Promise.all([
    Reservation.find(reservationQuery).select("tableId").lean(),
    Waitlist.find(holdQuery).select("offeredTableId").lean(),
  ]);
  return new Set([
    ...reservations.map((r) => String(r.tableId)),
    ...holds.map((h) => String(h.offeredTableId)),
  ]);
}

async function hasTableConflict({ tableId, ...slot }) {
  const busy = await getBusyTableIds(slot);
  return busy.has(String(tableId));
}

// Every busy block on one day: [{ tableId, startTime, endTime }]
async function loadDayBusy(restaurantId, date) {
  const [reservations, holds] = await Promise.all([
    Reservation.find({
      restaurant: restaurantId,
      date,
      status: { $in: ACTIVE_RESERVATION_STATUSES },
    })
      .select("tableId startTime endTime")
      .lean(),
    Waitlist.find({
      restaurant: restaurantId,
      date,
      status: "Offered",
      offerExpiresAt: { $gt: new Date() },
    })
      .select("offeredTableId startTime endTime")
      .lean(),
  ]);
  return [
    ...reservations.map((r) => ({ tableId: String(r.tableId), startTime: r.startTime, endTime: r.endTime })),
    ...holds.map((h) => ({ tableId: String(h.offeredTableId), startTime: h.startTime, endTime: h.endTime })),
  ];
}

// First free table (smallest that fits) for a slot, or null. slot = { date, startTime, endTime, partySize, seatingPreference }
async function findFreeTable(restaurant, slot) {
  const area = normalizeSeatingPreference(slot.seatingPreference);
  const candidates = matchingTables(restaurant, slot.partySize, area);
  if (candidates.length === 0) return null;
  const busy = await getBusyTableIds({
    restaurantId: restaurant._id,
    date: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
  });
  return candidates.find((t) => !busy.has(String(t._id))) || null;
}

module.exports = {
  TIME_REGEX,
  SLOT_INTERVAL_MINUTES,
  parseTimeMinutes,
  formatMinutes,
  assertValidDate,
  parsePartySize,
  normalizeSeatingPreference,
  getRestaurantSchedule,
  computeValidatedSlot,
  todayLocal,
  slotStartMs,
  matchingTables,
  getBusyTableIds,
  hasTableConflict,
  loadDayBusy,
  findFreeTable,
};

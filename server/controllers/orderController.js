const Restaurant = require("../models/Restaurant");
const VenueConfig = require("../models/VenueConfig");
const Reservation = require("../models/Reservation");
const { ACTIVE_RESERVATION_STATUSES } = require("../models/Reservation");
const Dish = require("../models/Dish");
const Order = require("../models/Order");
const Address = require("../models/Address");
const { ORDER_STATUSES, FULFILLMENTS, DELIVERY_TYPES } = require("../models/Order");
const RecurringOrderPlan = require("../models/RecurringOrderPlan");
const { PLAN_FREQUENCIES } = require("../models/RecurringOrderPlan");
const { asyncHandler, httpError, assertRestaurantOwner, assertEmail } = require("../utils/helpers");
const {
  onOrderConfirmed,
  onOrderStatusUpdated,
  onRecurringSeriesStatusUpdated,
  attachQr,
  sendOrderEmail,
  sendOwnerOrderAlert,
} = require("../services/confirmations");
const { issueQr, findQr } = require("../utils/qr");
const { quoteDelivery, ensureRestaurantCoordinates } = require("../utils/geo");
const { createNotification } = require("../services/notifications");
const googleCalendarService = require("../services/googleCalendarService");
const { price } = require("../services/rewards");
const { Redemption } = require("../models/Rewards");
const { writeReceipt, receiptNumber } = require("../services/receipt");

const MAX_QTY_PER_DISH = 20;
const MAX_RECURRING_OCCURRENCES = 30;
const ACTIVE_SCHEDULE_SLOT_STATUSES = [
  "Pending",
  "Confirmed",
  "Preparing",
  "Ready",
  "Out for Delivery",
];
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function todayLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function assertValidDate(dateStr, label = "scheduledDate") {
  if (typeof dateStr !== "string" || !DATE_REGEX.test(dateStr)) {
    throw httpError(400, `${label} must be in YYYY-MM-DD format`);
  }
  const [, y, m, d] = DATE_REGEX.exec(dateStr).map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) {
    throw httpError(400, `Invalid calendar date for ${label}`);
  }
  return dateStr;
}

function parseTimeMinutes(hhmm, label = "Time") {
  if (typeof hhmm !== "string" || !TIME_REGEX.test(hhmm)) {
    throw httpError(400, `${label} must be in 24-hour HH:mm format`);
  }
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatMinutes(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function formatTime12h(hhmm) {
  const [hStr, mStr] = hhmm.split(":");
  const h24 = Number(hStr);
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${mStr} ${period}`;
}

function formatSlotLabel(startTime, endTime) {
  return `${formatTime12h(startTime)} - ${formatTime12h(endTime)}`;
}

async function getDeliveryConfig(restaurant) {
  const venue = await VenueConfig.getSingleton();
  const openTime =
    restaurant.deliveryHours?.openTime || venue?.openingHours?.openTime || "10:00";
  const closeTime =
    restaurant.deliveryHours?.closeTime || venue?.openingHours?.closeTime || "22:00";
  const prepTimeMinutes = restaurant.prepTimeMinutes ?? 30;
  const slotDurationMinutes = restaurant.slotDurationMinutes ?? 30;
  const maxOrdersPerSlot = restaurant.maxOrdersPerSlot ?? 5;
  const cutoffMinutesBeforeSlot = restaurant.cutoffMinutesBeforeSlot ?? 60;

  return {
    openTime,
    closeTime,
    openMin: parseTimeMinutes(openTime, "openTime"),
    closeMin: parseTimeMinutes(closeTime, "closeTime"),
    prepTimeMinutes,
    slotDurationMinutes,
    maxOrdersPerSlot,
    cutoffMinutesBeforeSlot,
  };
}

function computeCutoffAt(dateStr, slotStartTime, cutoffMinutesBeforeSlot) {
  const startMs = new Date(`${dateStr}T${slotStartTime}:00`).getTime();
  return new Date(startMs - cutoffMinutesBeforeSlot * 60 * 1000);
}

async function buildDeliverySlots({ restaurant, date, excludeOrderId = null }) {
  assertValidDate(date, "date");
  const cfg = await getDeliveryConfig(restaurant);
  if (cfg.openMin >= cfg.closeMin) {
    throw httpError(400, "Restaurant delivery hours are invalid");
  }

  const now = new Date();
  const today = todayLocal();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const isPastDate = date < today;
  const isToday = date === today;
  const earliestTodayMin = nowMinutes + cfg.prepTimeMinutes;

  const activeQuery = {
    restaurant: restaurant._id,
    deliveryType: "scheduled",
    scheduledDate: date,
    status: { $in: ACTIVE_SCHEDULE_SLOT_STATUSES },
  };
  if (excludeOrderId) {
    activeQuery._id = { $ne: excludeOrderId };
  }

  const activeOrders = await Order.find(activeQuery).select("slotStartTime").lean();
  const counts = new Map();
  for (const o of activeOrders) {
    if (!o.slotStartTime) continue;
    counts.set(o.slotStartTime, (counts.get(o.slotStartTime) || 0) + 1);
  }

  const slots = [];
  for (
    let startMin = cfg.openMin;
    startMin + cfg.slotDurationMinutes <= cfg.closeMin;
    startMin += cfg.slotDurationMinutes
  ) {
    const endMin = startMin + cfg.slotDurationMinutes;
    const slotStartTime = formatMinutes(startMin);
    const slotEndTime = formatMinutes(endMin);
    const label = formatSlotLabel(slotStartTime, slotEndTime);

    const bookedCount = counts.get(slotStartTime) || 0;
    const remainingCapacity = Math.max(0, cfg.maxOrdersPerSlot - bookedCount);
    const isPastOrTooSoon = isPastDate || (isToday && startMin < earliestTodayMin);
    const isFull = remainingCapacity <= 0;

    slots.push({
      label,
      slotStartTime,
      slotEndTime,
      bookedCount,
      maxOrdersPerSlot: cfg.maxOrdersPerSlot,
      remainingCapacity,
      isFull,
      isPastOrTooSoon,
      available: !isPastOrTooSoon && !isFull,
    });
  }

  return {
    restaurantId: restaurant._id,
    restaurantName: restaurant.name,
    date,
    deliveryHours: { openTime: cfg.openTime, closeTime: cfg.closeTime },
    prepTimeMinutes: cfg.prepTimeMinutes,
    slotDurationMinutes: cfg.slotDurationMinutes,
    maxOrdersPerSlot: cfg.maxOrdersPerSlot,
    cutoffMinutesBeforeSlot: cfg.cutoffMinutesBeforeSlot,
    slots,
  };
}

function matchRequestedSlot(slots, { slotStartTime, scheduledTimeSlot, timeSlot }) {
  const targetStart = slotStartTime ? String(slotStartTime).trim() : "";
  const targetLabel = String(scheduledTimeSlot || timeSlot || "")
    .trim()
    .replace(/\u2013/g, "-");

  return slots.find((s) => {
    if (targetStart && s.slotStartTime === targetStart) return true;
    if (targetLabel && s.label.toLowerCase() === targetLabel.toLowerCase()) return true;
    return false;
  });
}

// ---- Delivery Address & Coordinates ----
// Delivery to a Chef's Chair seat and pickup have no address and no delivery fee.
const NO_DELIVERY = {
  fields: { deliveryAddress: "", deliveryAddressId: null, deliveryLatitude: null, deliveryLongitude: null, distanceKm: null },
  fee: 0,
};

const roundMoney = (n) => Math.round(n * 100) / 100;

// Delivery to an address needs one of the customer's saved addresses. Its stored coordinates are checked
// against the restaurant's delivery radius, and the distance gives the delivery fee.
async function resolveDeliveryAddress({ restaurant, customerId, addressId }) {
  if (!addressId) {
    throw httpError(400, "Choose one of your saved delivery addresses (or a Chef's Chair booking)");
  }
  const saved = await Address.findById(addressId);
  if (!saved || String(saved.customerId) !== String(customerId)) {
    throw httpError(404, "Delivery address not found");
  }
  await ensureRestaurantCoordinates(restaurant);
  const quote = quoteDelivery(restaurant, saved.latitude, saved.longitude);
  if (!quote.withinRadius) {
    throw httpError(
      400,
      `This address is ${quote.distanceKm} km from ${restaurant.name}, outside its ${quote.radiusKm} km delivery radius`
    );
  }
  return {
    fields: {
      deliveryAddress: saved.address,
      deliveryAddressId: saved._id,
      deliveryLatitude: saved.latitude,
      deliveryLongitude: saved.longitude,
      distanceKm: quote.distanceKm,
    },
    fee: quote.deliveryFee,
  };
}

async function resolveAndPriceItems(restaurantId, items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "Add at least one dish to the order");
  }

  const quantities = new Map();
  const instructions = new Map();
  for (const item of items) {
    const qty = Number(item.quantity);
    if (!item.dishId || !Number.isInteger(qty) || qty < 1) {
      throw httpError(400, "Every item needs a dishId and a whole quantity of at least 1");
    }
    const id = String(item.dishId);
    quantities.set(id, (quantities.get(id) || 0) + qty);
    const note = typeof item.specialInstructions === "string" ? item.specialInstructions.trim() : "";
    if (note) {
      const prev = instructions.get(id);
      const merged = prev && prev !== note ? `${prev}; ${note}` : note;
      instructions.set(id, merged.slice(0, 200));
    }
  }
  for (const qty of quantities.values()) {
    if (qty > MAX_QTY_PER_DISH) {
      throw httpError(400, `You can order at most ${MAX_QTY_PER_DISH} of one dish`);
    }
  }

  const dishes = await Dish.find({ _id: { $in: [...quantities.keys()] }, restaurant: restaurantId });
  if (dishes.length !== quantities.size) {
    throw httpError(400, "Some dishes were not found at this restaurant");
  }
  const unavailable = dishes.find((d) => !d.isAvailable);
  if (unavailable) {
    throw httpError(400, `${unavailable.name} is not available right now`);
  }

  const orderItems = dishes.map((d) => ({
    dish: d._id,
    name: d.name,
    price: d.price,
    quantity: quantities.get(String(d._id)),
    specialInstructions: instructions.get(String(d._id)) || "",
  }));
  const total = Math.round(orderItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

  return { orderItems, total };
}

async function resolveOptionalReservation(reservationId, customerId) {
  if (!reservationId) return null;
  const reservation = await Reservation.findById(reservationId);
  if (!reservation) throw httpError(404, "Reservation not found");
  if (String(reservation.customerId) !== String(customerId)) {
    throw httpError(403, "That reservation is not yours");
  }
  if (!ACTIVE_RESERVATION_STATUSES.includes(reservation.status)) {
    throw httpError(
      400,
      `That reservation is ${reservation.status}, so food cannot be linked to it`
    );
  }
  if (new Date(`${reservation.date}T${reservation.endTime}:00`).getTime() <= Date.now()) {
    throw httpError(400, "That reservation has already ended");
  }
  return reservation;
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

function getDayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function buildRecurringDates({ startDate, endDate, occurrenceCount, weeksCount, frequency, daysOfWeek }) {
  assertValidDate(startDate, "startDate");
  const today = todayLocal();
  if (startDate < today) {
    throw httpError(400, "startDate cannot be in the past");
  }

  let allowedDays;
  if (frequency === "daily") {
    allowedDays = null;
  } else if (frequency === "weekdays") {
    allowedDays = new Set([1, 2, 3, 4, 5]);
  } else if (frequency === "weekly_custom") {
    if (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0) {
      throw httpError(400, "Select at least one day of week for custom recurring deliveries");
    }
    const cleaned = daysOfWeek.map(Number);
    if (cleaned.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw httpError(400, "daysOfWeek must contain integers from 0 (Sun) to 6 (Sat)");
    }
    allowedDays = new Set(cleaned);
  } else {
    throw httpError(400, `frequency must be one of: ${PLAN_FREQUENCIES.join(", ")}`);
  }

  let finalEndDate = endDate ? assertValidDate(endDate, "endDate") : "";
  let maxCount = occurrenceCount ? Number(occurrenceCount) : MAX_RECURRING_OCCURRENCES;
  if (!finalEndDate && weeksCount) {
    const w = Number(weeksCount);
    if (!Number.isInteger(w) || w < 1) throw httpError(400, "weeksCount must be at least 1");
    finalEndDate = addDaysToDateStr(startDate, w * 7 - 1);
  }
  if (finalEndDate && finalEndDate < startDate) {
    throw httpError(400, "endDate cannot be earlier than startDate");
  }
  if (!Number.isInteger(maxCount) || maxCount < 1) {
    throw httpError(400, "occurrenceCount must be at least 1");
  }
  maxCount = Math.min(maxCount, MAX_RECURRING_OCCURRENCES);

  const dates = [];
  for (let offset = 0; offset < 365 && dates.length < maxCount; offset++) {
    const candidate = addDaysToDateStr(startDate, offset);
    if (finalEndDate && candidate > finalEndDate) break;
    const dow = getDayOfWeek(candidate);
    if (!allowedDays || allowedDays.has(dow)) {
      dates.push(candidate);
    }
  }

  if (dates.length === 0) {
    throw httpError(400, "No matching dates found for the selected recurring schedule");
  }
  return { dates, allowedDays: allowedDays ? [...allowedDays] : [], finalEndDate };
}

// GET /api/orders/delivery-slots?restaurantId=...&date=YYYY-MM-DD   (public)
exports.getDeliverySlots = asyncHandler(async (req, res) => {
  const { restaurantId, date } = req.query;
  if (!restaurantId || !date) {
    throw httpError(400, "restaurantId and date (YYYY-MM-DD) are required");
  }
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  if (restaurant.isCentral) {
    throw httpError(400, "Select a partner restaurant to check food delivery slots");
  }

  const data = await buildDeliverySlots({ restaurant, date });
  res.json(data);
});

// PUT /api/orders/restaurant/:restaurantId/delivery-settings   (owner/admin)
exports.updateDeliverySettings = asyncHandler(async (req, res) => {
  const restaurant = await assertRestaurantOwner(req.params.restaurantId, req.user);
  const {
    deliveryHours,
    prepTimeMinutes,
    slotDurationMinutes,
    maxOrdersPerSlot,
    cutoffMinutesBeforeSlot,
  } = req.body;

  if (deliveryHours !== undefined) {
    const openTime = deliveryHours.openTime || restaurant.deliveryHours?.openTime || "10:00";
    const closeTime = deliveryHours.closeTime || restaurant.deliveryHours?.closeTime || "22:00";
    const openMin = parseTimeMinutes(openTime, "openTime");
    const closeMin = parseTimeMinutes(closeTime, "closeTime");
    if (openMin >= closeMin) {
      throw httpError(400, "Delivery opening time must be earlier than closing time");
    }
    restaurant.deliveryHours = { openTime, closeTime };
  }
  if (prepTimeMinutes !== undefined) {
    const v = Number(prepTimeMinutes);
    if (!Number.isFinite(v) || v < 0) throw httpError(400, "prepTimeMinutes must be 0 or more");
    restaurant.prepTimeMinutes = v;
  }
  if (slotDurationMinutes !== undefined) {
    const v = Number(slotDurationMinutes);
    if (!Number.isFinite(v) || v < 15) throw httpError(400, "slotDurationMinutes must be at least 15");
    restaurant.slotDurationMinutes = v;
  }
  if (maxOrdersPerSlot !== undefined) {
    const v = Number(maxOrdersPerSlot);
    if (!Number.isInteger(v) || v < 1) throw httpError(400, "maxOrdersPerSlot must be at least 1");
    restaurant.maxOrdersPerSlot = v;
  }
  if (cutoffMinutesBeforeSlot !== undefined) {
    const v = Number(cutoffMinutesBeforeSlot);
    if (!Number.isFinite(v) || v < 0) {
      throw httpError(400, "cutoffMinutesBeforeSlot must be 0 or more");
    }
    restaurant.cutoffMinutesBeforeSlot = v;
  }

  await restaurant.save();
  res.json({
    restaurantId: restaurant._id,
    deliveryHours: restaurant.deliveryHours,
    prepTimeMinutes: restaurant.prepTimeMinutes,
    slotDurationMinutes: restaurant.slotDurationMinutes,
    maxOrdersPerSlot: restaurant.maxOrdersPerSlot,
    cutoffMinutesBeforeSlot: restaurant.cutoffMinutesBeforeSlot,
  });
});

// POST /api/orders   (customer - ASAP pickup/delivery or Scheduled delivery)
exports.createOrder = asyncHandler(async (req, res) => {
  const {
    restaurantId,
    items,
    fulfillment,
    deliveryType = "asap",
    scheduledDate,
    scheduledTimeSlot,
    slotStartTime,
    addressId,
    reservationId,
    customerName,
    customerEmail,
    customerPhone,
    notes,
  } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) {
    throw httpError(400, "customerName is required");
  }
  const email = assertEmail(customerEmail);
  if (!FULFILLMENTS.includes(fulfillment)) {
    throw httpError(400, `fulfillment must be one of: ${FULFILLMENTS.join(", ")}`);
  }
  if (!DELIVERY_TYPES.includes(deliveryType)) {
    throw httpError(400, `deliveryType must be one of: ${DELIVERY_TYPES.join(", ")}`);
  }

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  if (restaurant.isCentral) {
    throw httpError(400, "Chef's Chair provides seats — order food from one of the partner restaurants");
  }

  const { orderItems, total } = await resolveAndPriceItems(restaurant._id, items);

  const reservation = await resolveOptionalReservation(reservationId, req.user.id);

  // Delivering to a saved address: coordinates are checked against the delivery radius and give the fee
  let delivery = NO_DELIVERY;
  if (fulfillment === "delivery" && !reservation) {
    delivery = await resolveDeliveryAddress({ restaurant, customerId: req.user.id, addressId });
  }

  let scheduleFields = {
    deliveryType: fulfillment === "delivery" ? deliveryType : "asap",
    scheduledDate: null,
    scheduledTimeSlot: null,
    slotStartTime: null,
    slotEndTime: null,
    cutoffAt: null,
  };

  if (fulfillment === "delivery" && deliveryType === "scheduled") {
    if (!scheduledDate) {
      throw httpError(400, "scheduledDate is required for scheduled deliveries");
    }
    const slotsData = await buildDeliverySlots({ restaurant, date: scheduledDate });
    const chosenSlot = matchRequestedSlot(slotsData.slots, { slotStartTime, scheduledTimeSlot });
    if (!chosenSlot) {
      throw httpError(400, "Selected delivery time slot does not match restaurant schedule");
    }
    if (chosenSlot.isPastOrTooSoon) {
      throw httpError(
        400,
        `Selected slot must be at least ${slotsData.prepTimeMinutes} minutes from now`
      );
    }
    if (chosenSlot.isFull) {
      throw httpError(409, `Delivery slot ${chosenSlot.label} is full`);
    }

    scheduleFields = {
      deliveryType: "scheduled",
      scheduledDate,
      scheduledTimeSlot: chosenSlot.label,
      slotStartTime: chosenSlot.slotStartTime,
      slotEndTime: chosenSlot.slotEndTime,
      cutoffAt: computeCutoffAt(
        scheduledDate,
        chosenSlot.slotStartTime,
        slotsData.cutoffMinutesBeforeSlot
      ),
    };
  }

  // Promo discount and reward points apply to the dishes only, not to the delivery fee
  const { promoCode, usePoints } = req.body.rewards || {};
  const deal = await price(req.user.id, {
    restaurantId: restaurant._id,
    subtotal: total,
    items: orderItems,
    promoCode,
    usePoints,
  });

  const order = await Order.create({
    restaurant: restaurant._id,
    reservation: reservation ? reservation._id : null,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    fulfillment,
    ...delivery.fields,
    ...scheduleFields,
    items: orderItems,
    subtotal: total,
    deliveryFee: delivery.fee,
    discount: roundMoney(deal.promoDiscount + deal.pointsDiscount),
    total: roundMoney(deal.total + delivery.fee),
    notes: notes ? String(notes).trim() : "",
  });
  await Redemption.create({
    ...deal,
    promoCode: deal.appliedPromo?.code || promoCode || "",
    order: order._id,
    customerId: order.customerId,
  });

  sendOrderEmail(order, {
    restaurantName: restaurant.name,
    headline: "Order Received",
    note: `We received your order at ${restaurant.name}. You will receive your QR code once confirmed.`,
  }).catch(() => {});
  sendOwnerOrderAlert(order, { event: "new", restaurant, restaurantName: restaurant.name }).catch(() => {});

  res.status(201).json(order);
});

// POST /api/orders/recurring   (customer creates a recurring delivery plan + child scheduled orders)
exports.createRecurringOrder = asyncHandler(async (req, res) => {
  const {
    restaurantId,
    items,
    addressId,
    notes,
    frequency,
    daysOfWeek,
    timeSlot,
    slotStartTime,
    startDate,
    endDate,
    occurrenceCount,
    weeksCount,
    customerName,
    customerEmail,
    customerPhone,
  } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) {
    throw httpError(400, "customerName is required");
  }
  const email = assertEmail(customerEmail);

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  if (restaurant.isCentral) {
    throw httpError(400, "Select a partner restaurant for recurring food deliveries");
  }

  const { orderItems, total } = await resolveAndPriceItems(restaurant._id, items);
  const delivery = await resolveDeliveryAddress({ restaurant, customerId: req.user.id, addressId });
  const orderTotal = roundMoney(total + delivery.fee); // per delivery: dishes + delivery fee
  const { dates, allowedDays, finalEndDate } = buildRecurringDates({
    startDate,
    endDate,
    occurrenceCount,
    weeksCount,
    frequency,
    daysOfWeek,
  });

  // Verify the timeSlot aligns with this restaurant's slot template
  const templateSlots = await buildDeliverySlots({ restaurant, date: dates[0] });
  const templateSlot = matchRequestedSlot(templateSlots.slots, {
    slotStartTime,
    scheduledTimeSlot: timeSlot,
    timeSlot,
  });
  if (!templateSlot) {
    throw httpError(400, "Selected timeSlot does not match this restaurant's delivery slots");
  }

  const plan = await RecurringOrderPlan.create({
    restaurant: restaurant._id,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    items: orderItems,
    subtotal: total,
    deliveryFee: delivery.fee,
    total: orderTotal,
    ...delivery.fields,
    notes: notes ? String(notes).trim() : "",
    frequency,
    daysOfWeek: allowedDays,
    timeSlot: templateSlot.label,
    slotStartTime: templateSlot.slotStartTime,
    slotEndTime: templateSlot.slotEndTime,
    startDate,
    endDate: finalEndDate || "",
    occurrenceCount: occurrenceCount ? Number(occurrenceCount) : dates.length,
    status: "Active",
  });

  const createdOrders = [];
  const skippedDates = [];

  for (const date of dates) {
    const dayData = await buildDeliverySlots({ restaurant, date });
    const daySlot = dayData.slots.find((s) => s.slotStartTime === templateSlot.slotStartTime);
    if (!daySlot || daySlot.isPastOrTooSoon) {
      skippedDates.push({ date, reason: "Past prep-time cutoff for today" });
      continue;
    }
    if (daySlot.isFull) {
      skippedDates.push({ date, reason: "Delivery slot is at full capacity" });
      continue;
    }

    const order = await Order.create({
      restaurant: restaurant._id,
      customerId: String(req.user.id),
      customerName: plan.customerName,
      customerEmail: plan.customerEmail,
      customerPhone: plan.customerPhone,
      fulfillment: "delivery",
      deliveryType: "scheduled",
      scheduledDate: date,
      scheduledTimeSlot: daySlot.label,
      slotStartTime: daySlot.slotStartTime,
      slotEndTime: daySlot.slotEndTime,
      ...delivery.fields,
      cutoffAt: computeCutoffAt(date, daySlot.slotStartTime, dayData.cutoffMinutesBeforeSlot),
      recurringPlan: plan._id,
      items: orderItems,
      subtotal: total,
      deliveryFee: delivery.fee,
      total: orderTotal,
      notes: plan.notes,
      status: "Pending",
    });
    createdOrders.push(order);
  }

  if (createdOrders.length === 0) {
    await RecurringOrderPlan.deleteOne({ _id: plan._id });
    throw httpError(
      409,
      `No deliveries could be scheduled: ${skippedDates.map((s) => `${s.date} (${s.reason})`).join(", ")}`
    );
  }

  sendOrderEmail(createdOrders[0], {
    restaurantName: restaurant.name,
    headline: "Recurring Delivery Series Created",
    note: `${createdOrders.length} scheduled deliveries created (${frequency.replace("_", " ")}, ${templateSlot.label}).`,
  }).catch(() => {});
  sendOwnerOrderAlert(createdOrders[0], {
    event: "new",
    restaurant,
    restaurantName: restaurant.name,
  }).catch(() => {});

  res.status(201).json({ plan, orders: createdOrders, skippedDates });
});

// GET /api/orders/my   (customer)
exports.getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ customerId: String(req.user.id) })
    .populate("restaurant", "name cutoffMinutesBeforeSlot")
    .populate("reservation", "date timeSlot startTime endTime tableNumber tableLabel")
    .populate("recurringPlan", "frequency daysOfWeek timeSlot startDate endDate status")
    .sort({ createdAt: -1 })
    .lean();
  await attachQr("order", orders); // adds `qr` to Confirmed orders
  res.json(orders);
});

// GET /api/orders/:id/receipt   (customer downloads the PDF receipt of a finished order, any number of times)
exports.downloadReceipt = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");

  const requesterId = String(req.user?._id || req.user?.id || req.headers["x-user-id"] || "");
  const requesterEmail = req.user?.email ? String(req.user.email).trim().toLowerCase() : "";
  const restaurant = await Restaurant.findById(order.restaurant).select("name owner ownerEmail email");

  const isCustomerMatch =
    (requesterId && String(order.customerId) === requesterId) ||
    (requesterId && order.userId && String(order.userId) === requesterId) ||
    (requesterEmail && order.customerEmail && String(order.customerEmail).toLowerCase() === requesterEmail) ||
    String(order.customerId) === "demo-customer";

  const isRestaurantOwner =
    req.user?.role === "admin" ||
    (req.user?.role === "owner" &&
      (!restaurant?.owner ||
        String(restaurant.owner) === requesterId ||
        (requesterEmail && restaurant?.ownerEmail && restaurant.ownerEmail.toLowerCase() === requesterEmail)));

  if (!isCustomerMatch && !isRestaurantOwner) {
    throw httpError(403, "You can only download receipts for your own orders");
  }
  if (!["Delivered", "Completed"].includes(order.status)) {
    throw httpError(400, "A receipt is available once the order is completed");
  }
  const redemption = await Redemption.findOne({ order: order._id });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="receipt-${receiptNumber(order)}.pdf"`);
  writeReceipt(res, { order, restaurantName: restaurant ? restaurant.name : "Restaurant", redemption });
});

// GET /api/orders/recurring/my   (customer)
exports.getMyRecurringPlans = asyncHandler(async (req, res) => {
  const plans = await RecurringOrderPlan.find({ customerId: String(req.user.id) })
    .populate("restaurant", "name")
    .sort({ createdAt: -1 })
    .lean();
  res.json(plans);
});

// PATCH /api/orders/:id/reschedule   (customer)
exports.rescheduleOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  if (String(order.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only reschedule your own orders");
  }
  if (order.deliveryType !== "scheduled") {
    throw httpError(400, "Only scheduled deliveries can be rescheduled");
  }
  if (!["Pending", "Confirmed"].includes(order.status)) {
    throw httpError(400, `Cutoff time has passed; a ${order.status} order cannot be rescheduled.`);
  }
  if (order.cutoffAt && new Date() > order.cutoffAt) {
    throw httpError(400, "Cutoff time has passed; this delivery can no longer be rescheduled.");
  }

  const restaurant = await Restaurant.findById(order.restaurant);
  if (!restaurant) throw httpError(404, "Restaurant not found");

  const nextDate = req.body.scheduledDate || order.scheduledDate;
  const slotsData = await buildDeliverySlots({
    restaurant,
    date: nextDate,
    excludeOrderId: order._id,
  });
  const chosenSlot = matchRequestedSlot(slotsData.slots, {
    slotStartTime: req.body.slotStartTime,
    scheduledTimeSlot: req.body.scheduledTimeSlot || req.body.timeSlot,
  });

  if (!chosenSlot) {
    throw httpError(400, "Selected delivery time slot is invalid");
  }
  if (chosenSlot.isPastOrTooSoon) {
    throw httpError(
      400,
      `Selected slot must be at least ${slotsData.prepTimeMinutes} minutes from now`
    );
  }
  if (chosenSlot.isFull) {
    throw httpError(409, `Delivery slot ${chosenSlot.label} is full`);
  }

  order.scheduledDate = nextDate;
  order.scheduledTimeSlot = chosenSlot.label;
  order.slotStartTime = chosenSlot.slotStartTime;
  order.slotEndTime = chosenSlot.slotEndTime;
  order.cutoffAt = computeCutoffAt(
    nextDate,
    chosenSlot.slotStartTime,
    slotsData.cutoffMinutesBeforeSlot
  );
  // Moving the delivery to another saved address: radius check, distance and fee are recalculated
  if (req.body.addressId && !order.reservation) {
    const delivery = await resolveDeliveryAddress({
      restaurant,
      customerId: order.customerId,
      addressId: req.body.addressId,
    });
    const subtotal = order.subtotal ?? order.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    Object.assign(order, delivery.fields);
    order.subtotal = subtotal;
    order.deliveryFee = delivery.fee;
    order.total = roundMoney(subtotal + delivery.fee - (order.discount || 0));
  }

  if (order.googleCalendarEventId || order.calendarSyncStatus === "synced" || order.status === "Confirmed") {
    const syncResult = await googleCalendarService.updateDeliveryCalendarEvent(order, restaurant);
    order.googleCalendarEventId = syncResult.googleCalendarEventId;
    order.googleCalendarHtmlLink = syncResult.googleCalendarHtmlLink;
    order.calendarSyncStatus = syncResult.calendarSyncStatus;
  }

  await order.save();

  // Notify restaurant owner
  const ownerId = restaurant.owner ? String(restaurant.owner) : "dev-owner";
  await createNotification(ownerId, {
    type: "order-rescheduled",
    title: "Delivery rescheduled",
    message: `${order.customerName} moved delivery #${String(order._id).slice(-6)} to ${order.scheduledDate} (${order.scheduledTimeSlot}).`,
    data: { orderId: String(order._id), restaurantId: String(restaurant._id) },
  }).catch((err) => console.error("Notification failed:", err.message));

  const existingQr = await findQr("order", order._id).catch(() => null);
  sendOrderEmail(order, {
    restaurantName: restaurant.name,
    qr: existingQr,
    headline: "Delivery Rescheduled",
    note: `Your scheduled delivery has been updated to ${order.scheduledDate} (${order.scheduledTimeSlot}).`,
  }).catch(() => {});

  res.json(order);
});

// PATCH /api/orders/recurring/:planId/status   (owner/admin confirms or declines an entire recurring series)
exports.updateRecurringPlanStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!["Confirmed", "Declined"].includes(status)) {
    throw httpError(400, "status must be Confirmed or Declined");
  }

  const plan = await RecurringOrderPlan.findById(req.params.planId);
  if (!plan) throw httpError(404, "Recurring order plan not found");
  const restaurant = await assertRestaurantOwner(plan.restaurant, req.user);

  const eligibleStatuses = status === "Confirmed" ? ["Pending"] : ["Pending", "Confirmed"];
  const childOrders = await Order.find({
    recurringPlan: plan._id,
    status: { $in: eligibleStatuses },
  }).sort({ scheduledDate: 1 });

  const updatedOrders = [];
  for (const order of childOrders) {
    order.status = status;

    if (status === "Confirmed") {
      const syncResult = await googleCalendarService.createDeliveryCalendarEvent(order, restaurant);
      order.googleCalendarEventId = syncResult.googleCalendarEventId;
      order.googleCalendarHtmlLink = syncResult.googleCalendarHtmlLink;
      order.calendarSyncStatus = syncResult.calendarSyncStatus;
      await order.save();
      await issueQr("order", order._id).catch((err) =>
        console.error("Recurring order QR generation failed:", err.message)
      );
    } else {
      if (order.googleCalendarEventId) {
        await googleCalendarService.deleteDeliveryCalendarEvent(order);
        order.googleCalendarEventId = null;
        order.googleCalendarHtmlLink = null;
        order.calendarSyncStatus = "not_applicable";
      }
      await order.save();
    }

    updatedOrders.push(order);
  }

  if (updatedOrders.length > 0) {
    await onRecurringSeriesStatusUpdated({
      plan,
      restaurant,
      orders: updatedOrders,
      status,
    }).catch((err) => console.error("Recurring series notification/email failed:", err.message));
  }

  res.json({ plan, updatedCount: updatedOrders.length, orders: updatedOrders });
});

// PATCH /api/orders/:id   and   PUT /api/orders/:id   (customer edits a Pending order)
exports.updateOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  if (String(order.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only edit your own orders");
  }
  if (order.status !== "Pending") {
    throw httpError(400, "Order can no longer be edited once accepted by the restaurant.");
  }
  if (order.deliveryType === "scheduled" && order.cutoffAt && new Date() > order.cutoffAt) {
    throw httpError(400, "Cutoff time has passed; this delivery can no longer be edited.");
  }

  const restaurant = await Restaurant.findById(order.restaurant);
  if (!restaurant) throw httpError(404, "Restaurant not found");

  const nextFulfillment =
    req.body.fulfillment !== undefined ? req.body.fulfillment : order.fulfillment;
  if (!FULFILLMENTS.includes(nextFulfillment)) {
    throw httpError(400, `fulfillment must be one of: ${FULFILLMENTS.join(", ")}`);
  }

  const nextDeliveryType =
    nextFulfillment === "delivery"
      ? req.body.deliveryType !== undefined
        ? req.body.deliveryType
        : order.deliveryType
      : "asap";
  if (!DELIVERY_TYPES.includes(nextDeliveryType)) {
    throw httpError(400, `deliveryType must be one of: ${DELIVERY_TYPES.join(", ")}`);
  }

  let nextItems = order.items;
  let nextSubtotal =
    order.subtotal ??
    Math.round(order.items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
  if (req.body.items !== undefined) {
    const priced = await resolveAndPriceItems(restaurant._id, req.body.items);
    nextItems = priced.orderItems;
    nextSubtotal = priced.total;
  }

  const nextReservationId =
    req.body.reservationId !== undefined ? req.body.reservationId || null : order.reservation;
  const reservation = await resolveOptionalReservation(nextReservationId, req.user.id);

  let nextDelivery = {
    fee: order.deliveryFee || 0,
    fields: {
      addressId: order.addressId || null,
      deliveryAddress: order.deliveryAddress || "",
      deliveryLatitude: order.deliveryLatitude ?? null,
      deliveryLongitude: order.deliveryLongitude ?? null,
      distanceKm: order.distanceKm ?? null,
    },
  };

  if (nextFulfillment !== "delivery" || reservation) {
    nextDelivery = NO_DELIVERY;
  } else {
    const targetAddressId =
      req.body.addressId !== undefined ? req.body.addressId : order.addressId;
    const needsAddressLookup =
      req.body.addressId !== undefined ||
      order.fulfillment !== "delivery" ||
      Boolean(order.reservation && !reservation);
    if (needsAddressLookup || (!order.deliveryAddress && targetAddressId)) {
      nextDelivery = await resolveDeliveryAddress({
        restaurant,
        customerId: req.user.id,
        addressId: targetAddressId,
      });
    } else if (req.body.deliveryAddress !== undefined && !targetAddressId) {
      nextDelivery = {
        ...nextDelivery,
        fields: {
          ...nextDelivery.fields,
          deliveryAddress: String(req.body.deliveryAddress || "").trim(),
        },
      };
    }
  }

  if (nextFulfillment === "delivery" && nextDeliveryType === "scheduled") {
    const nextDate = req.body.scheduledDate || order.scheduledDate;
    const slotChanged =
      req.body.scheduledDate !== undefined ||
      req.body.slotStartTime !== undefined ||
      req.body.scheduledTimeSlot !== undefined ||
      order.deliveryType !== "scheduled";
    if (slotChanged) {
      if (!nextDate) {
        throw httpError(400, "scheduledDate is required for scheduled deliveries");
      }
      const slotsData = await buildDeliverySlots({
        restaurant,
        date: nextDate,
        excludeOrderId: order._id,
      });
      const chosenSlot = matchRequestedSlot(slotsData.slots, {
        slotStartTime: req.body.slotStartTime ?? order.slotStartTime,
        scheduledTimeSlot: req.body.scheduledTimeSlot ?? order.scheduledTimeSlot,
      });
      if (!chosenSlot) {
        throw httpError(400, "Selected delivery time slot does not match restaurant schedule");
      }
      if (chosenSlot.isPastOrTooSoon) {
        throw httpError(
          400,
          `Selected slot must be at least ${slotsData.prepTimeMinutes} minutes from now`
        );
      }
      if (chosenSlot.isFull) {
        throw httpError(409, `Delivery slot ${chosenSlot.label} is full`);
      }
      order.deliveryType = "scheduled";
      order.scheduledDate = nextDate;
      order.scheduledTimeSlot = chosenSlot.label;
      order.slotStartTime = chosenSlot.slotStartTime;
      order.slotEndTime = chosenSlot.slotEndTime;
      order.cutoffAt = computeCutoffAt(
        nextDate,
        chosenSlot.slotStartTime,
        slotsData.cutoffMinutesBeforeSlot
      );
    }
  } else {
    order.deliveryType = "asap";
    order.scheduledDate = null;
    order.scheduledTimeSlot = null;
    order.slotStartTime = null;
    order.slotEndTime = null;
    order.cutoffAt = null;
  }

  order.fulfillment = nextFulfillment;
  order.reservation = reservation ? reservation._id : null;
  order.items = nextItems;
  order.subtotal = nextSubtotal;
  order.deliveryFee = nextDelivery.fee;
  order.discount = Math.min(order.discount || 0, nextSubtotal); // the discount given at checkout stays, but never exceeds the dishes
  order.total = roundMoney(nextSubtotal + nextDelivery.fee - order.discount);
  Object.assign(order, nextDelivery.fields);

  if (req.body.notes !== undefined) {
    order.notes = String(req.body.notes || "").trim().slice(0, 300);
  }
  if (req.body.customerPhone !== undefined) {
    order.customerPhone = String(req.body.customerPhone || "").trim();
  }

  await order.save();
  await order.populate([
    { path: "restaurant", select: "name location" },
    { path: "reservation", select: "date timeSlot startTime endTime tableNumber tableLabel" },
  ]);

  sendOrderEmail(order, {
    restaurantName: restaurant.name,
    headline: "Order Updated",
    note: "Your pending order details have been updated.",
  }).catch(() => {});
  sendOwnerOrderAlert(order, { event: "updated", restaurant, restaurantName: restaurant.name }).catch(() => {});

  res.json(order);
});

// PATCH /api/orders/:id/cancel   (customer)
exports.cancelOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  if (String(order.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only cancel your own orders");
  }

  if (order.status !== "Pending") {
    throw httpError(400, `Order can no longer be cancelled because it is ${order.status}`);
  }
  if (order.deliveryType === "scheduled" && order.cutoffAt && new Date() > order.cutoffAt) {
    throw httpError(400, "Cutoff time has passed; this delivery can no longer be cancelled.");
  }

  if (order.googleCalendarEventId) {
    await googleCalendarService.deleteDeliveryCalendarEvent(order);
    order.googleCalendarEventId = null;
    order.googleCalendarHtmlLink = null;
    order.calendarSyncStatus = "not_applicable";
  }

  order.status = "Cancelled";
  await order.save();
  onOrderStatusUpdated(order, "Cancelled").catch(() => {});
  sendOwnerOrderAlert(order, { event: "cancelled" }).catch(() => {});
  res.json(order);
});

// PATCH /api/orders/recurring/:planId/cancel   (customer cancels recurring plan + future eligible child orders)
exports.cancelRecurringPlan = asyncHandler(async (req, res) => {
  const plan = await RecurringOrderPlan.findById(req.params.planId);
  if (!plan) throw httpError(404, "Recurring plan not found");
  if (String(plan.customerId) !== String(req.user.id)) {
    throw httpError(403, "You can only cancel your own recurring plans");
  }
  if (plan.status === "Cancelled") {
    throw httpError(400, "This recurring plan is already cancelled");
  }

  plan.status = "Cancelled";
  await plan.save();

  const now = new Date();
  const childOrders = await Order.find({
    recurringPlan: plan._id,
    status: { $in: ["Pending", "Confirmed"] },
  });

  let cancelledOrderCount = 0;
  let skippedPastCutoffCount = 0;

  for (const child of childOrders) {
    if (child.cutoffAt && now > child.cutoffAt) {
      skippedPastCutoffCount += 1;
      continue;
    }
    if (child.googleCalendarEventId) {
      await googleCalendarService.deleteDeliveryCalendarEvent(child);
      child.googleCalendarEventId = null;
      child.googleCalendarHtmlLink = null;
      child.calendarSyncStatus = "not_applicable";
    }
    child.status = "Cancelled";
    await child.save();
    cancelledOrderCount += 1;
  }

  res.json({ plan, cancelledOrderCount, skippedPastCutoffCount });
});

const RECURRING_PLAN_POPULATE = "frequency daysOfWeek timeSlot startDate endDate occurrenceCount status";

async function attachPendingSeriesCounts(orders) {
  const planIds = [
    ...new Set(
      orders
        .map((o) => o.recurringPlan?._id || o.recurringPlan)
        .filter(Boolean)
        .map((id) => String(id))
    ),
  ];

  const counts = new Map();
  if (planIds.length > 0) {
    const objectIds = planIds.map((id) => new Order.base.Types.ObjectId(id));
    const grouped = await Order.aggregate([
      { $match: { recurringPlan: { $in: objectIds }, status: "Pending" } },
      { $group: { _id: "$recurringPlan", count: { $sum: 1 } } },
    ]);
    for (const row of grouped) {
      counts.set(String(row._id), row.count);
    }
  }

  for (const o of orders) {
    const planId = o.recurringPlan?._id || o.recurringPlan;
    o.pendingSeriesCount = planId ? counts.get(String(planId)) || 0 : 0;
  }
}

// GET /api/orders/restaurant/:restaurantId   (owner/admin)
exports.getRestaurantOrders = asyncHandler(async (req, res) => {
  await assertRestaurantOwner(req.params.restaurantId, req.user);
  const filter = { restaurant: req.params.restaurantId };
  if (req.query.status && req.query.status !== "All") {
    if (!ORDER_STATUSES.includes(req.query.status)) {
      throw httpError(400, `status must be one of: ${ORDER_STATUSES.join(", ")}`);
    }
    filter.status = req.query.status;
  }
  const orders = await Order.find(filter)
    .populate("reservation", "date timeSlot startTime endTime tableNumber tableLabel")
    .populate("recurringPlan", RECURRING_PLAN_POPULATE)
    .sort({ createdAt: -1 })
    .lean();
  await attachPendingSeriesCounts(orders);
  res.json(orders);
});

// GET /api/orders/restaurant/:restaurantId/schedule-queue?date=YYYY-MM-DD   (owner/admin)
exports.getRestaurantScheduleQueue = asyncHandler(async (req, res) => {
  const restaurant = await assertRestaurantOwner(req.params.restaurantId, req.user);
  const date = req.query.date ? assertValidDate(req.query.date, "date") : todayLocal();

  const [slotsData, asapOrders, scheduledOrders] = await Promise.all([
    buildDeliverySlots({ restaurant, date }),
    Order.find({
      restaurant: restaurant._id,
      deliveryType: { $ne: "scheduled" },
      status: { $in: ["Pending", "Confirmed", "Preparing", "Ready", "Out for Delivery"] },
    })
      .populate("reservation", "date timeSlot tableNumber tableLabel")
      .sort({ createdAt: -1 })
      .lean(),
    Order.find({
      restaurant: restaurant._id,
      deliveryType: "scheduled",
      scheduledDate: date,
    })
      .populate("recurringPlan", RECURRING_PLAN_POPULATE)
      .sort({ slotStartTime: 1, createdAt: 1 })
      .lean(),
  ]);

  await attachPendingSeriesCounts(scheduledOrders);

  const byStart = new Map();
  for (const s of slotsData.slots) {
    byStart.set(s.slotStartTime, {
      label: s.label,
      slotStartTime: s.slotStartTime,
      slotEndTime: s.slotEndTime,
      bookedCount: s.bookedCount,
      maxOrdersPerSlot: s.maxOrdersPerSlot,
      orders: [],
    });
  }

  for (const o of scheduledOrders) {
    const key = o.slotStartTime || "unscheduled";
    if (!byStart.has(key)) {
      byStart.set(key, {
        label: o.scheduledTimeSlot || key,
        slotStartTime: key,
        slotEndTime: o.slotEndTime || "",
        bookedCount: ACTIVE_SCHEDULE_SLOT_STATUSES.includes(o.status) ? 1 : 0,
        maxOrdersPerSlot: slotsData.maxOrdersPerSlot,
        orders: [],
      });
    }
    byStart.get(key).orders.push(o);
  }

  const slotBuckets = [...byStart.values()]
    .filter((b) => b.orders.length > 0 || b.bookedCount > 0)
    .sort((a, b) => a.slotStartTime.localeCompare(b.slotStartTime));

  res.json({
    restaurantId: restaurant._id,
    date,
    maxOrdersPerSlot: slotsData.maxOrdersPerSlot,
    prepTimeMinutes: slotsData.prepTimeMinutes,
    slotDurationMinutes: slotsData.slotDurationMinutes,
    cutoffMinutesBeforeSlot: slotsData.cutoffMinutesBeforeSlot,
    deliveryHours: slotsData.deliveryHours,
    asapOrders,
    slotBuckets,
  });
});

const OWNER_TRANSITIONS = {
  Confirmed: ["Pending"],
  Preparing: ["Confirmed"],
  Ready: ["Confirmed", "Preparing"],
  "Out for Delivery": ["Confirmed", "Preparing", "Ready"],
  Delivered: ["Confirmed", "Preparing", "Ready", "Out for Delivery"],
  Completed: ["Pending", "Confirmed", "Preparing", "Ready", "Out for Delivery", "Delivered"],
  Declined: ["Pending", "Confirmed"],
  Cancelled: ["Pending", "Confirmed", "Preparing", "Ready", "Out for Delivery"],
};

// PATCH /api/orders/:id/status   (owner/admin)
exports.updateOrderStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  const restaurant = await assertRestaurantOwner(order.restaurant, req.user);

  const allowedFrom = OWNER_TRANSITIONS[status];
  if (!allowedFrom) {
    throw httpError(400, `status must be one of: ${Object.keys(OWNER_TRANSITIONS).join(", ")}`);
  }

  if (!allowedFrom.includes(order.status)) {
    throw httpError(400, `Cannot transition order from ${order.status} to ${status}`);
  }

  order.status = status;

  if (status === "Confirmed" && order.deliveryType === "scheduled") {
    const syncResult = await googleCalendarService.createDeliveryCalendarEvent(order, restaurant);
    order.googleCalendarEventId = syncResult.googleCalendarEventId;
    order.googleCalendarHtmlLink = syncResult.googleCalendarHtmlLink;
    order.calendarSyncStatus = syncResult.calendarSyncStatus;
  } else if (["Declined", "Cancelled"].includes(status) && order.googleCalendarEventId) {
    await googleCalendarService.deleteDeliveryCalendarEvent(order);
    order.googleCalendarEventId = null;
    order.googleCalendarHtmlLink = null;
    order.calendarSyncStatus = "not_applicable";
  }

  await order.save();

  if (status === "Confirmed") {
    await onOrderConfirmed(order).catch((err) => console.error("Order QR/email failed:", err.message));
  } else {
    await onOrderStatusUpdated(order, status).catch((err) =>
      console.error("Order status notification failed:", err.message)
    );
  }

  res.json(order);
});

// PATCH /api/orders/recurring/:planId/status   (owner/admin confirms or declines an entire recurring series)
exports.updateRecurringPlanStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!["Confirmed", "Declined"].includes(status)) {
    throw httpError(400, "status must be Confirmed or Declined");
  }

  const plan = await RecurringOrderPlan.findById(req.params.planId);
  if (!plan) throw httpError(404, "Recurring order plan not found");
  const restaurant = await assertRestaurantOwner(plan.restaurant, req.user);

  const eligibleStatuses = status === "Confirmed" ? ["Pending"] : ["Pending", "Confirmed"];
  const childOrders = await Order.find({
    recurringPlan: plan._id,
    status: { $in: eligibleStatuses },
  }).sort({ scheduledDate: 1 });

  const updatedOrders = [];
  for (const order of childOrders) {
    order.status = status;

    if (status === "Confirmed") {
      const syncResult = await googleCalendarService.createDeliveryCalendarEvent(order, restaurant);
      order.googleCalendarEventId = syncResult.googleCalendarEventId;
      order.googleCalendarHtmlLink = syncResult.googleCalendarHtmlLink;
      order.calendarSyncStatus = syncResult.calendarSyncStatus;
      await order.save();
      await issueQr("order", order._id).catch((err) =>
        console.error("Recurring order QR generation failed:", err.message)
      );
    } else {
      if (order.googleCalendarEventId) {
        await googleCalendarService.deleteDeliveryCalendarEvent(order);
        order.googleCalendarEventId = null;
        order.googleCalendarHtmlLink = null;
        order.calendarSyncStatus = "not_applicable";
      }
      await order.save();
    }

    updatedOrders.push(order);
  }

  if (updatedOrders.length > 0) {
    await onRecurringSeriesStatusUpdated({
      plan,
      restaurant,
      orders: updatedOrders,
      status,
    }).catch((err) => console.error("Recurring series notification/email failed:", err.message));
  }

  res.json({ plan, updatedCount: updatedOrders.length, orders: updatedOrders });
});

const Restaurant = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const { ACTIVE_RESERVATION_STATUSES } = require("../models/Reservation");
const Dish = require("../models/Dish");
const Order = require("../models/Order");
const { ORDER_STATUSES, FULFILLMENTS } = require("../models/Order");
const { asyncHandler, httpError, assertRestaurantOwner, assertEmail } = require("../utils/helpers");
const { onOrderConfirmed, attachQr } = require("../services/confirmations");
const { createNotification } = require("../services/notifications");

const MAX_QTY_PER_DISH = 20;

// POST /api/orders   (customer) - food from ONE partner restaurant, delivered to the Chef's Table seat or picked up
exports.createOrder = asyncHandler(async (req, res) => {
  const { restaurantId, items, fulfillment, reservationId, customerName, customerEmail, customerPhone, notes } = req.body;

  if (!restaurantId) throw httpError(400, "restaurantId is required");
  if (!customerName || !String(customerName).trim()) throw httpError(400, "customerName is required");
  const email = assertEmail(customerEmail);
  if (!FULFILLMENTS.includes(fulfillment)) throw httpError(400, `fulfillment must be one of: ${FULFILLMENTS.join(", ")}`);
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, "Add at least one dish to the order");

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  if (restaurant.isCentral) throw httpError(400, "Chef's Table provides seats - order food from one of the partner restaurants");

  // Merge repeated dishes and check quantities
  const quantities = new Map();
  for (const item of items) {
    const qty = Number(item.quantity);
    if (!item.dishId || !Number.isInteger(qty) || qty < 1) {
      throw httpError(400, "Every item needs a dishId and a whole quantity of at least 1");
    }
    const id = String(item.dishId);
    quantities.set(id, (quantities.get(id) || 0) + qty);
  }
  for (const qty of quantities.values()) {
    if (qty > MAX_QTY_PER_DISH) throw httpError(400, `You can order at most ${MAX_QTY_PER_DISH} of one dish`);
  }

  // Prices always come from the database, never from the client
  const dishes = await Dish.find({ _id: { $in: [...quantities.keys()] }, restaurant: restaurant._id });
  if (dishes.length !== quantities.size) throw httpError(400, "Some dishes were not found at this restaurant");
  const unavailable = dishes.find((d) => !d.isAvailable);
  if (unavailable) throw httpError(400, `${unavailable.name} is not available right now`);

  const orderItems = dishes.map((d) => ({ dish: d._id, name: d.name, price: d.price, quantity: quantities.get(String(d._id)) }));
  const total = Math.round(orderItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

  let reservation = null;
  if (fulfillment === "delivery") {
    if (!reservationId) throw httpError(400, "Choose the Chef's Table booking this order should be delivered to");
    reservation = await Reservation.findById(reservationId);
    if (!reservation) throw httpError(404, "Reservation not found");
    if (String(reservation.customerId) !== String(req.user.id)) throw httpError(403, "That reservation is not yours");
    if (!ACTIVE_RESERVATION_STATUSES.includes(reservation.status)) {
      throw httpError(400, `That reservation is ${reservation.status}, so food cannot be delivered to it`);
    }
    if (new Date(`${reservation.date}T${reservation.endTime}:00`).getTime() <= Date.now()) {
      throw httpError(400, "That reservation has already ended");
    }
  }

  const order = await Order.create({
    restaurant: restaurant._id,
    reservation: reservation ? reservation._id : null,
    customerId: String(req.user.id),
    customerName: String(customerName).trim(),
    customerEmail: email,
    customerPhone: customerPhone ? String(customerPhone).trim() : "",
    fulfillment,
    items: orderItems,
    total,
    notes: notes ? String(notes).trim() : "",
  });
  res.status(201).json(order);
});

// GET /api/orders/my   (customer)
exports.getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ customerId: String(req.user.id) })
    .populate("restaurant", "name")
    .populate("reservation", "date timeSlot startTime endTime tableNumber tableLabel")
    .sort({ createdAt: -1 })
    .lean();
  await attachQr("order", orders); // adds `qr` to Confirmed orders
  res.json(orders);
});

// PATCH /api/orders/:id/cancel   (customer) - only before the restaurant accepted it
exports.cancelOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  if (String(order.customerId) !== String(req.user.id)) throw httpError(403, "You can only cancel your own orders");
  if (order.status !== "Pending") throw httpError(400, `Cannot cancel an order that is ${order.status}`);
  order.status = "Cancelled";
  await order.save();
  res.json(order);
});

// GET /api/orders/restaurant/:restaurantId   (owner/admin)
exports.getRestaurantOrders = asyncHandler(async (req, res) => {
  await assertRestaurantOwner(req.params.restaurantId, req.user);
  const filter = { restaurant: req.params.restaurantId };
  if (req.query.status) {
    if (!ORDER_STATUSES.includes(req.query.status)) throw httpError(400, `status must be one of: ${ORDER_STATUSES.join(", ")}`);
    filter.status = req.query.status;
  }
  const orders = await Order.find(filter)
    .populate("reservation", "date timeSlot startTime endTime tableNumber tableLabel")
    .sort({ createdAt: -1 })
    .lean();
  res.json(orders);
});

// PATCH /api/orders/:id/status   (owner/admin) - accept or decline a pending order.
// "Completed" is NOT set here: it happens when staff scan the order's QR code at handover.
exports.updateOrderStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!["Confirmed", "Declined"].includes(status)) throw httpError(400, "status must be Confirmed or Declined");

  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, "Order not found");
  await assertRestaurantOwner(order.restaurant, req.user);
  if (order.status !== "Pending") throw httpError(400, `Only pending orders can be updated (this one is ${order.status})`);

  order.status = status;
  await order.save();

  if (status === "Confirmed") {
    await onOrderConfirmed(order).catch((err) => console.error("Order QR/email failed:", err.message));
  } else {
    await createNotification(order.customerId, {
      type: "order-declined",
      title: "Order declined",
      message: "The restaurant could not accept your order.",
      data: { orderId: String(order._id) },
    }).catch((err) => console.error("Notification failed:", err.message));
  }
  res.json(order);
});

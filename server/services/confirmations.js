// What happens when a reservation or order is confirmed: create its QR code,
// and notify the customer in the app.
const Restaurant = require("../models/Restaurant");
const { issueQr, findQr } = require("../utils/qr");
const { createNotification } = require("./notifications");
const { todayLocal } = require("../utils/slots");
const emailService = require("./emailService");

async function onReservationConfirmed(reservation) {
  const restaurant = reservation.restaurant
    ? await Restaurant.findById(reservation.restaurant).select("name").lean()
    : null;
  const name = restaurant ? restaurant.name : (reservation.venueName || "Chef's Chair");
  const slotTime = reservation.timeSlot || reservation.startTime;
  const tableNum = reservation.tableNumber || reservation.tableLabel;
  const qr = await issueQr("reservation", reservation._id);

  await createNotification(reservation.customerId, {
    type: "reservation-confirmed",
    title: "Seat confirmed",
    message: `Table ${tableNum}, ${reservation.date} at ${slotTime}. Your QR code is in My Reservations.`,
    data: { reservationId: String(reservation._id) },
  });

  await emailService
    .sendReservationEmail(reservation, {
      qr,
      headline: "Reservation Confirmed",
      note: `Your table at ${name} is confirmed! Present the QR code below when you check in.`,
    })
    .catch((err) => console.error("Reservation confirmation email failed:", err.message));

  return qr;
}

async function onOrderConfirmed(order) {
  const restaurant = await Restaurant.findById(order.restaurant).select("name").lean();
  const name = restaurant ? restaurant.name : "the restaurant";
  const qr = await issueQr("order", order._id);

  await createNotification(order.customerId, {
    type: "order-confirmed",
    title: "Order confirmed",
    message: `${name} accepted your order. The QR code is in My Orders.`,
    data: { orderId: String(order._id) },
  });

  await emailService
    .sendOrderEmail(order, {
      restaurantName: name,
      qr,
      headline: "Order Confirmed",
      note: `${name} accepted your order! Show the QR code below when receiving your order.`,
    })
    .catch((err) => console.error("Order confirmation email failed:", err.message));

  return qr;
}

async function onRecurringSeriesStatusUpdated({ plan, restaurant, orders, status }) {
  const name = restaurant ? restaurant.name : "the restaurant";
  const count = orders.length;
  const freqLabel = String(plan.frequency || "").replace("_", " ");
  const verb = status === "Confirmed" ? "confirmed" : "declined";
  const message = `${count} recurring deliveries for ${name} (${plan.timeSlot}, ${freqLabel}) were ${verb}.`;

  await createNotification(plan.customerId, {
    type: status === "Confirmed" ? "order-confirmed" : "order-declined",
    title: status === "Confirmed" ? "Recurring deliveries confirmed" : "Recurring deliveries declined",
    message,
    data: { recurringPlanId: String(plan._id) },
  });

  if (orders.length > 0) {
    const firstQr =
      status === "Confirmed" ? await findQr("order", orders[0]._id).catch(() => null) : null;
    await emailService
      .sendOrderEmail(orders[0], {
        restaurantName: name,
        qr: firstQr,
        headline: status === "Confirmed" ? "Recurring Deliveries Confirmed" : "Recurring Deliveries Declined",
        note: message,
      })
      .catch((err) => console.error("Recurring series email failed:", err.message));
  }
}

const ORDER_STATUS_MESSAGES = {
  Preparing: (name) => ({ title: "Order preparing", message: `${name} is now preparing your order.` }),
  Ready: (name, order) => ({
    title: "Order ready",
    message:
      order.fulfillment === "dine-in"
        ? `Your dine-in pre-order from ${name} is ready.`
        : `Your order from ${name} is ready for pickup/handover.`,
  }),
  "Out for Delivery": (name) => ({
    title: "Out for delivery",
    message: `Your order from ${name} is out for delivery!`,
  }),
  Delivered: (name) => ({ title: "Order delivered", message: `Your order from ${name} has been delivered.` }),
  Completed: (name) => ({ title: "Order completed", message: `Your order from ${name} is marked completed.` }),
  Declined: (name) => ({ title: "Order declined", message: `${name} declined your order.` }),
  Cancelled: (name) => ({ title: "Order cancelled", message: `Your order from ${name} was cancelled.` }),
};

async function onOrderStatusUpdated(order, status) {
  const builder = ORDER_STATUS_MESSAGES[status];
  if (!builder) return;
  const restaurant = await Restaurant.findById(order.restaurant).select("name").lean();
  const name = restaurant ? restaurant.name : "the restaurant";
  const { title, message } = builder(name, order);

  await createNotification(order.customerId, {
    type: `order-${status.toLowerCase().replace(/\s+/g, "-")}`,
    title,
    message,
    data: { orderId: String(order._id), status },
  });

  const qr = await findQr("order", order._id).catch(() => null);
  await emailService
    .sendOrderEmail(order, {
      restaurantName: name,
      qr,
      headline: title,
      note: message,
    })
    .catch((err) => console.error("Order status email failed:", err.message));
}

// Add `qr` ({ reference, image, used }) to Confirmed bookings in a list (used by the "my ..." endpoints).
// This only READS codes. They are created once, at the moment the booking is confirmed.
async function attachQr(kind, docs) {
  const today = todayLocal();
  for (const doc of docs) {
    if (doc.status !== "Confirmed") continue;
    if (kind === "reservation" && doc.date < today) continue;
    try {
      const qr = await findQr(kind, doc._id);
      if (!qr) continue;
      doc.qr = { reference: qr.reference, image: qr.image, used: qr.used };
    } catch (err) {
      console.error("Could not load QR code:", err.message);
    }
  }
}

module.exports = {
  ...emailService,
  onReservationConfirmed,
  onOrderConfirmed,
  onOrderStatusUpdated,
  onRecurringSeriesStatusUpdated,
  attachQr,
};

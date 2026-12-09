// What happens when a reservation or order is confirmed: create its QR code,
// notify the customer in the app, and email them the QR code.
const Restaurant = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const { issueQr, findQr } = require("../utils/qr");
const { sendEmail, esc } = require("../utils/email");
const { createNotification } = require("./notifications");
const { todayLocal } = require("../utils/slots");

// Email with the QR image attached (and shown inline). The reference is also in the text as a fallback.
function sendBookingEmail({ to, subject, heading, lines, qr }) {
  const text = `${heading}\n\n${lines.join("\n")}\n\nCode: ${qr.reference}`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px">
      <h2 style="margin:0 0 12px">${esc(heading)}</h2>
      ${lines.map((l) => `<p style="margin:4px 0">${esc(l)}</p>`).join("")}
      ${qr.image ? `<p><img src="cid:booking-qr" alt="QR code ${esc(qr.reference)}" width="220" height="220"></p>` : ""}
      <p style="margin:4px 0"><strong>Code: ${esc(qr.reference)}</strong></p>
    </div>`;
  const attachments = qr.image
    ? [{
        filename: `${qr.reference}.png`,
        content: qr.image.split(",")[1],
        encoding: "base64",
        contentType: "image/png",
        cid: "booking-qr",
        contentDisposition: "attachment",
      }]
    : [];
  return sendEmail({ to, subject, text, html, attachments });
}

async function onReservationConfirmed(reservation) {
  const restaurant = reservation.restaurant
    ? await Restaurant.findById(reservation.restaurant).select("name").lean()
    : null;
  const name = restaurant ? restaurant.name : (reservation.venueName || "Chef's Chair");
  const slotTime = reservation.timeSlot || reservation.startTime;
  const tableNum = reservation.tableNumber || reservation.tableLabel;
  const area = reservation.seatingArea || reservation.seatingPreference;
  const qr = await issueQr("reservation", reservation._id);

  await createNotification(reservation.customerId, {
    type: "reservation-confirmed",
    title: "Seat confirmed",
    message: `Table ${tableNum}, ${reservation.date} at ${slotTime}. Your QR code is in My Reservations.`,
    data: { reservationId: String(reservation._id) },
  });

  if (reservation.customerEmail) {
    sendBookingEmail({
      to: reservation.customerEmail,
      subject: `Your seat at ${name} is confirmed`,
      heading: `Seat confirmed at ${name}`,
      lines: [
        `Guest: ${reservation.customerName}`,
        `Date: ${reservation.date}, ${slotTime} - ${reservation.endTime}`,
        `Table: ${tableNum} (${area}), party of ${reservation.partySize}`,
      ],
      qr,
    });
  }
  return qr;
}

async function onOrderConfirmed(order) {
  const restaurant = await Restaurant.findById(order.restaurant).select("name").lean();
  const name = restaurant ? restaurant.name : "the restaurant";
  const qr = await issueQr("order", order._id);

  let where = "Pick up at the restaurant";
  if (order.fulfillment === "delivery") {
    const reservation = order.reservation ? await Reservation.findById(order.reservation).lean() : null;
    if (order.deliveryType === "scheduled") {
      where = `Scheduled delivery on ${order.scheduledDate} (${order.scheduledTimeSlot}) to ${order.deliveryAddress || "Chef's Chair"}`;
    } else if (reservation) {
      where = `Delivery to Chef's Chair, table ${reservation.tableNumber || reservation.tableLabel} (${reservation.date}, ${reservation.timeSlot || reservation.startTime})`;
    } else if (order.deliveryAddress) {
      where = `ASAP delivery to ${order.deliveryAddress}`;
    } else {
      where = "Delivery to your seat at Chef's Chair";
    }
  }

  await createNotification(order.customerId, {
    type: "order-confirmed",
    title: "Order confirmed",
    message: `${name} accepted your order. The QR code is in My Orders.`,
    data: { orderId: String(order._id) },
  });

  sendBookingEmail({
    to: order.customerEmail,
    subject: `Your order from ${name} is confirmed`,
    heading: `Order confirmed by ${name}`,
    lines: [
      ...order.items.map((i) => `${i.quantity} x ${i.name}`),
      `Total: ${order.total}`,
      where,
    ],
    qr,
  });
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

  const dateLines = orders.slice(0, 10).map((o) => `• ${o.scheduledDate} (${o.scheduledTimeSlot})`);
  if (orders.length > 10) dateLines.push(`...and ${orders.length - 10} more`);

  sendEmail({
    to: plan.customerEmail,
    subject: `${count} recurring deliveries at ${name} ${verb}`,
    text: `${message}\n\nDates:\n${dateLines.join("\n")}\n\nAddress: ${plan.deliveryAddress || "Chef's Chair"}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px"><h2>Recurring deliveries ${esc(verb)}</h2><p>${esc(message)}</p><p><strong>Address:</strong> ${esc(plan.deliveryAddress || "Chef's Chair")}</p><ul>${dateLines.map((d) => `<li>${esc(d.replace(/^• /, ""))}</li>`).join("")}</ul></div>`,
  });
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

module.exports = { onReservationConfirmed, onOrderConfirmed, onRecurringSeriesStatusUpdated, attachQr };

const QrCode = require("../models/QrCode");
const Reservation = require("../models/Reservation");
const Order = require("../models/Order");
const { asyncHandler, httpError, assertRestaurantOwner, assertAdmin } = require("../utils/helpers");
const { parsePayload, tokenMatches } = require("../utils/qr");
const { todayLocal } = require("../utils/slots");
const { createNotification } = require("../services/notifications");

// POST /api/qr/verify   (staff: owner/admin)   body: { code }  where code = the text inside the QR code
// Checks in a reservation, or marks an order as handed over. Each code works exactly once.
exports.verify = asyncHandler(async (req, res) => {
  const parsed = parsePayload(req.body.code);
  if (!parsed) throw httpError(400, "This is not a Chef's Chair code");

  const qr = await QrCode.findOne({ reference: parsed.reference });
  // Same message for "unknown" and "wrong token" so codes cannot be guessed
  if (!qr || !tokenMatches(qr.token, parsed.token)) throw httpError(404, "Code not recognised");
  if (qr.used) throw httpError(409, `${qr.reference} was already used on ${qr.usedAt.toLocaleString()}`);

  const Model = qr.kind === "reservation" ? Reservation : Order;
  const booking = await Model.findById(qr.refId);
  if (!booking) throw httpError(404, "The booking for this code no longer exists");

  // Reservation codes belong to Chef's Table (admin); order codes to the restaurant that took the order
  if (qr.kind === "reservation") assertAdmin(req.user);
  else await assertRestaurantOwner(booking.restaurant, req.user);

  // Check everything BEFORE consuming the code, so a rejected scan can be retried later
  if (booking.status !== "Confirmed") {
    throw httpError(409, `This ${qr.kind} is ${booking.status}, not Confirmed, so the code cannot be used`);
  }
  if (qr.kind === "reservation" && booking.date !== todayLocal()) {
    throw httpError(409, `This reservation is for ${booking.date}, not today`);
  }

  // Consume the code atomically: if two scans arrive together, only one gets past this line
  const consumed = await QrCode.findOneAndUpdate(
    { _id: qr._id, used: false },
    { used: true, usedAt: new Date(), usedBy: String(req.user.id) },
    { new: true }
  );
  if (!consumed) throw httpError(409, `${qr.reference} was already used`);

  const nextStatus = qr.kind === "reservation" ? "CheckedIn" : "Completed";
  const updated = await Model.findOneAndUpdate({ _id: booking._id, status: "Confirmed" }, { status: nextStatus }, { new: true });
  if (!updated) {
    await QrCode.updateOne({ _id: qr._id }, { used: false, usedAt: null, usedBy: "" }); // status changed meanwhile: give the code back
    throw httpError(409, `This ${qr.kind} changed while scanning, please scan again`);
  }

  await createNotification(booking.customerId, {
    type: qr.kind === "reservation" ? "checked-in" : "order-handed-over",
    title: qr.kind === "reservation" ? "You're checked in" : "Order handed over",
    message: qr.kind === "reservation" ? "Welcome to Chef's Chair." : "Your order was handed over.",
    data: { [qr.kind === "reservation" ? "reservationId" : "orderId"]: String(booking._id) },
  }).catch((err) => console.error("Notification failed:", err.message));

  // Summary for the staff screen
  let summary;
  if (qr.kind === "reservation") {
    summary = {
      guest: updated.customerName,
      date: updated.date,
      time: `${updated.timeSlot || updated.startTime} - ${updated.endTime}`,
      table: updated.tableNumber || updated.tableLabel,
      partySize: updated.partySize,
    };
  } else {
    await updated.populate([{ path: "restaurant", select: "name" }, { path: "reservation", select: "tableNumber tableLabel" }]);
    summary = {
      guest: updated.customerName,
      restaurant: updated.restaurant ? updated.restaurant.name : "",
      fulfillment: updated.fulfillment,
      table: updated.reservation ? (updated.reservation.tableNumber || updated.reservation.tableLabel) : "",
      items: updated.items.map((i) => `${i.quantity} x ${i.name}`),
      total: updated.total,
    };
  }

  res.json({
    kind: qr.kind,
    reference: qr.reference,
    message: qr.kind === "reservation" ? "Reservation checked in" : "Order handover verified",
    summary,
  });
});

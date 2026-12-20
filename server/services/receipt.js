// Loaded lazily so a PDF-library problem can never stop the whole API from starting
let PDFDocument;
const getPDFDocument = () => (PDFDocument ||= require("pdfkit"));

// Standard PDF fonts cannot draw the taka sign, so the receipt uses "BDT"
const money = (n) => `BDT ${Number(n || 0).toFixed(2)}`;
const two = (n) => String(n).padStart(2, "0");

// The same order always gives the same receipt number, so a re-download is identical
function receiptNumber(order) {
  const d = new Date(order.createdAt);
  const day = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
  return `CC-${day}-${String(order._id).slice(-6).toUpperCase()}`;
}

const formatDateTime = (value) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

// Writes the receipt PDF into `stream` (an HTTP response)
function writeReceipt(stream, { order, restaurantName, redemption }) {
  const doc = new (getPDFDocument())({ size: "A4", margin: 50 });
  doc.pipe(stream);

  const left = 50;
  const right = doc.page.width - 50;
  const row = (label, value, opts = {}) => {
    const y = doc.y;
    doc.font(opts.bold ? "Helvetica-Bold" : "Helvetica").fontSize(opts.size || 11);
    doc.text(label, left, y, { width: 330 });
    doc.text(value, left + 330, y, { width: right - left - 330, align: "right" });
    doc.moveDown(0.4);
  };
  const line = () => {
    doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#999999").stroke();
    doc.moveDown(0.6);
  };

  doc.font("Helvetica-Bold").fontSize(20).text("Chef's Chair", left, doc.y, { width: right - left, align: "center" });
  doc.font("Helvetica").fontSize(12).text("Receipt", left, doc.y, { width: right - left, align: "center" });
  doc.moveDown();

  row("Receipt No.", receiptNumber(order));
  row("Date & Time", formatDateTime(order.createdAt));
  row("Restaurant", restaurantName);
  row("Customer", order.customerName);
  doc.moveDown(0.5);
  line();

  // Itemized dishes: name, quantity x price, line total
  doc.font("Helvetica-Bold").fontSize(11);
  const headerY = doc.y;
  doc.text("Item", left, headerY, { width: 250 });
  doc.text("Qty x Price", left + 250, headerY, { width: 120, align: "right" });
  doc.text("Amount", left + 370, headerY, { width: right - left - 370, align: "right" });
  doc.moveDown(0.5);
  for (const item of order.items) {
    const y = doc.y;
    doc.font("Helvetica").fontSize(11);
    doc.text(item.name, left, y, { width: 250 });
    const nextY = doc.y;
    doc.text(`${item.quantity} x ${Number(item.price).toFixed(2)}`, left + 250, y, { width: 120, align: "right" });
    doc.text((item.quantity * item.price).toFixed(2), left + 370, y, { width: right - left - 370, align: "right" });
    doc.y = Math.max(nextY, doc.y) + 4;
  }
  doc.moveDown(0.3);
  line();

  const subtotal = order.subtotal ?? order.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const discount = order.discount || 0;
  const pointsDiscount = Math.min(redemption?.pointsDiscount || 0, discount);
  const promoDiscount = Math.round((discount - pointsDiscount) * 100) / 100;

  row("Subtotal", money(subtotal));
  if (promoDiscount > 0) row("Promo discount", `- ${money(promoDiscount)}`);
  if (pointsDiscount > 0) row(`Reward points used (${redemption.pointsUsed} pts)`, `- ${money(pointsDiscount)}`);
  row("Delivery fee", money(order.deliveryFee));
  line();
  row("Total paid", money(order.total), { bold: true, size: 13 });

  doc.moveDown(2);
  doc.font("Helvetica").fontSize(10).fillColor("#666666");
  doc.text("Thank you for dining with Chef's Chair.", left, doc.y, { width: right - left, align: "center" });
  doc.end();
}

module.exports = { writeReceipt, receiptNumber };

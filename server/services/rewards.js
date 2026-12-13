const { Setting, Promo, Redemption } = require("../models/Rewards");
const Order = require("../models/Order");
const Reservation = require("../models/Reservation");
const { httpError } = require("../utils/helpers");

const getSettings = async () => (await Setting.findOne()) || Setting.create({});

// Balance = points from completed orders and attended visits, minus points spent.
// Cancelled or declined orders give their points back automatically.
async function getBalance(userId) {
  const customerId = String(userId);
  const s = await getSettings();
  const orders = await Order.find({ customerId });
  const visits = await Reservation.countDocuments({ customerId, status: { $in: ["CheckedIn", "Completed"] } });
  const used = await Redemption.find({ customerId });
  const dead = orders.filter((o) => ["Cancelled", "Declined"].includes(o.status)).map((o) => String(o._id));
  const earned = orders.filter((o) => o.status === "Completed")
    .reduce((sum, o) => sum + Math.floor((o.total / 100) * s.pointsPer100Taka), visits * s.pointsPerVisit);
  const spent = used.filter((r) => !dead.includes(String(r.order))).reduce((sum, r) => sum + r.pointsUsed, 0);
  return Math.max(0, earned - spent);
}

async function price(userId, { restaurantId, subtotal, promoCode = "", usePoints }) {
  const now = new Date();
  const code = String(promoCode).trim().toUpperCase();
  const promos = await Promo.find({
    code: { $in: ["", code] }, restaurant: { $in: [null, restaurantId] },
    startDate: { $lte: now }, endDate: { $gte: now }, minOrder: { $lte: subtotal },
  }).sort({ percent: -1 });
  if (code && !promos.some((p) => p.code === code)) throw httpError(400, "Promo code is invalid, expired or below the minimum order");
  const promo = code ? promos.find((p) => p.code === code) : promos[0];
  const promoDiscount = promo ? Math.round(subtotal * promo.percent) / 100 : 0;

  let pointsUsed = 0, pointsDiscount = 0;
  const { takaPer100Points: rate } = await getSettings();
  if (usePoints && rate > 0) {
    // never use more points than the bill needs
    pointsUsed = Math.min(await getBalance(userId), Math.floor(((subtotal - promoDiscount) * 100) / rate));
    pointsDiscount = Math.floor(pointsUsed * rate) / 100;
  }
  const total = Math.round((subtotal - promoDiscount - pointsDiscount) * 100) / 100;
  return { subtotal, promoDiscount, pointsUsed, pointsDiscount, total };
}
module.exports = { getSettings, getBalance, price };

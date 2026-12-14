const { Setting, Promo, Redemption } = require("../models/Rewards");
const Order = require("../models/Order");
const Reservation = require("../models/Reservation");
const { httpError } = require("../utils/helpers");

const getSettings = async () => (await Setting.findOne()) || Setting.create({});

const roundMoney = (val) => Math.round(Number(val || 0) * 100) / 100;

// Balance = points from delivered/completed orders and attended visits, minus points spent.
// Cancelled or declined orders return their spent points automatically.
async function getBalance(userId) {
  const customerId = String(userId || "");
  const s = await getSettings();
  const [orders, visits, used] = await Promise.all([
    Order.find({ customerId }).select("status total").lean(),
    Reservation.countDocuments({ customerId, status: { $in: ["CheckedIn", "Completed"] } }),
    Redemption.find({ customerId }).select("order pointsUsed").lean(),
  ]);

  const dead = new Set(
    orders.filter((o) => ["Cancelled", "Declined"].includes(o.status)).map((o) => String(o._id))
  );
  const earnedFromOrders = orders
    .filter((o) => ["Delivered", "Completed"].includes(o.status))
    .reduce((sum, o) => sum + Math.floor((Math.max(0, Number(o.total || 0)) / 100) * s.pointsPer100Taka), 0);
  const earned = earnedFromOrders + visits * s.pointsPerVisit;
  const spent = used
    .filter((r) => !dead.has(String(r.order)))
    .reduce((sum, r) => sum + (Number(r.pointsUsed) || 0), 0);
  return Math.max(0, earned - spent);
}

function computeEligibleSubtotal(promo, subtotal, items = []) {
  const dishIds = (promo.applicableDishes || []).map((id) => String(id));
  if (dishIds.length === 0 || !Array.isArray(items) || items.length === 0) {
    return subtotal;
  }
  const eligibleSet = new Set(dishIds);
  const matched = items.reduce((sum, item) => {
    const id = String(item.dish || item.dishId || item._id || "");
    if (!eligibleSet.has(id)) return sum;
    return sum + Number(item.price || 0) * Number(item.quantity || 1);
  }, 0);
  return roundMoney(matched);
}

function computePromoDiscountAmount(promo, eligibleSubtotal, subtotal) {
  if (!promo || eligibleSubtotal <= 0) return 0;
  const raw =
    promo.discountType === "flat"
      ? Number(promo.flatAmount || 0)
      : (eligibleSubtotal * Number(promo.percent || 0)) / 100;
  return roundMoney(Math.min(subtotal, eligibleSubtotal, Math.max(0, raw)));
}

async function price(userId, { restaurantId, subtotal, items = [], promoCode = "", usePoints = false }) {
  const safeSubtotal = Math.max(0, roundMoney(subtotal));
  const now = new Date();
  const code = String(promoCode || "").trim().toUpperCase();

  const candidatePromos = await Promo.find({
    isActive: { $ne: false },
    code: { $in: ["", code] },
    restaurant: { $in: [null, restaurantId || null] },
    startDate: { $lte: now },
    endDate: { $gte: now },
  }).lean();

  let chosenPromo = null;
  let promoDiscount = 0;

  if (code) {
    const match = candidatePromos.find((p) => p.code === code);
    if (!match) {
      throw httpError(400, "Promo code is invalid, inactive, expired, or not valid for this restaurant");
    }
    if (safeSubtotal < (match.minOrder || 0)) {
      throw httpError(400, `Minimum order of ${match.minOrder} required for code ${match.code}`);
    }
    const eligibleSub = computeEligibleSubtotal(match, safeSubtotal, items);
    if (eligibleSub <= 0) {
      throw httpError(400, `Promo code ${match.code} does not apply to the selected dishes`);
    }
    chosenPromo = match;
    promoDiscount = computePromoDiscountAmount(match, eligibleSub, safeSubtotal);
  } else {
    // Pick best eligible automatic promo (code === "")
    const autoPromos = candidatePromos.filter(
      (p) => p.code === "" && safeSubtotal >= (p.minOrder || 0)
    );
    for (const p of autoPromos) {
      const eligibleSub = computeEligibleSubtotal(p, safeSubtotal, items);
      const disc = computePromoDiscountAmount(p, eligibleSub, safeSubtotal);
      if (disc > promoDiscount) {
        promoDiscount = disc;
        chosenPromo = p;
      }
    }
  }

  let pointsUsed = 0;
  let pointsDiscount = 0;
  const { takaPer100Points: rate } = await getSettings();
  const remainingSubtotal = Math.max(0, roundMoney(safeSubtotal - promoDiscount));

  if (usePoints && rate > 0 && remainingSubtotal > 0) {
    const balance = await getBalance(userId);
    const maxPointsNeeded = Math.floor((remainingSubtotal * 100) / rate);
    pointsUsed = Math.min(balance, maxPointsNeeded);
    pointsDiscount = Math.min(remainingSubtotal, Math.floor(pointsUsed * rate) / 100);
    pointsDiscount = roundMoney(pointsDiscount);
  }

  const total = Math.max(0, roundMoney(safeSubtotal - promoDiscount - pointsDiscount));
  return {
    subtotal: safeSubtotal,
    promoDiscount,
    appliedPromo: chosenPromo
      ? {
          _id: chosenPromo._id,
          code: chosenPromo.code || "Automatic discount",
          discountType: chosenPromo.discountType || "percent",
          percent: chosenPromo.percent || 0,
          flatAmount: chosenPromo.flatAmount || 0,
        }
      : null,
    pointsUsed,
    pointsDiscount,
    total,
  };
}

module.exports = { getSettings, getBalance, price };

const router = require("express").Router();
const { Setting, Promo, Redemption } = require("../models/Rewards");
const { protect, requireRole } = require("../middleware/auth");
const Restaurant = require("../models/Restaurant");
const { asyncHandler: wrap, httpError, assertRestaurantOwner, assertAdmin } = require("../utils/helpers");
const { getBalance, getSettings, price } = require("../services/rewards");

router.use(protect);

function parsePromoPayload(body, existing = null) {
  const discountType = body.discountType || existing?.discountType || "percent";
  if (!["percent", "flat"].includes(discountType)) {
    throw httpError(400, "discountType must be percent or flat");
  }

  const percent =
    discountType === "percent" ? Number(body.percent ?? existing?.percent ?? 0) : 0;
  const flatAmount =
    discountType === "flat" ? Number(body.flatAmount ?? existing?.flatAmount ?? 0) : 0;

  if (discountType === "percent" && (Number.isNaN(percent) || percent < 1 || percent > 100)) {
    throw httpError(400, "Percent discount must be between 1 and 100");
  }
  if (discountType === "flat" && (Number.isNaN(flatAmount) || flatAmount <= 0)) {
    throw httpError(400, "Flat discount amount must be greater than 0");
  }

  const startRaw = body.startDate ?? (existing?.startDate ? existing.startDate.toISOString().slice(0, 10) : "");
  const endRaw = body.endDate ?? (existing?.endDate ? existing.endDate.toISOString().slice(0, 10) : "");
  const startDate = new Date(startRaw);
  const endDate = endRaw.includes("T") ? new Date(endRaw) : new Date(`${endRaw}T23:59:59`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    throw httpError(400, "Enter a valid start date and end date");
  }

  const restaurant =
    body.restaurant !== undefined ? body.restaurant || null : existing?.restaurant || null;

  const applicableDishes = Array.isArray(body.applicableDishes)
    ? body.applicableDishes.filter(Boolean)
    : existing?.applicableDishes || [];

  return {
    restaurant,
    code:
      body.code !== undefined
        ? String(body.code || "").trim().toUpperCase()
        : existing?.code || "",
    discountType,
    percent,
    flatAmount,
    minOrder: Number(body.minOrder ?? existing?.minOrder ?? 0) || 0,
    applicableDishes,
    isActive:
      body.isActive !== undefined
        ? body.isActive === true || body.isActive === "true"
        : existing?.isActive ?? true,
    startDate,
    endDate,
  };
}

// Customer & Owner: balance + current reward rates + customer redemption history
router.get(
  "/me",
  wrap(async (req, res) => {
    const customerId = String(req.user?._id || req.user?.id || "");
    const [balance, settings, redemptions] = await Promise.all([
      getBalance(customerId),
      getSettings(),
      Redemption.find({
        customerId,
        $or: [{ promoDiscount: { $gt: 0 } }, { pointsUsed: { $gt: 0 } }],
      })
        .populate("order", "total subtotal status createdAt restaurant")
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);
    res.json({ balance, settings, redemptions });
  })
);

// Owner only: configure reward earn & redeem rates
router.put(
  "/settings",
  requireRole("admin"), // platform-wide earn/redeem rates belong to Chef's Table
  wrap(async (req, res) => {
    const payload = {};
    for (const key of ["pointsPer100Taka", "pointsPerVisit", "takaPer100Points"]) {
      if (req.body[key] !== undefined) {
        const val = Number(req.body[key]);
        if (Number.isNaN(val) || val < 0) throw httpError(400, `${key} must be 0 or higher`);
        payload[key] = val;
      }
    }
    const updated = await Setting.findOneAndUpdate({}, payload, {
      new: true,
      upsert: true,
      runValidators: true,
    });
    res.json(updated);
  })
);

// Quote discount + points for cart / checkout
router.post(
  "/quote",
  wrap(async (req, res) => {
    const userId = String(req.user?._id || req.user?.id || "");
    res.json(await price(userId, req.body));
  })
);

// List promos (owners see all promos including inactive/upcoming; customers see active non-expired promos)
router.get(
  "/promos",
  wrap(async (req, res) => {
    let filter;
    if (req.user.role === "admin") filter = {};
    else if (req.user.role === "owner") {
      // owners manage only the discounts of their own restaurants
      const mine = await Restaurant.find({ owner: req.user.id }).select("_id").lean();
      filter = { restaurant: { $in: mine.map((r) => r._id) } };
    } else filter = { isActive: { $ne: false }, endDate: { $gte: new Date() } };
    const promos = await Promo.find(filter)
      .populate("applicableDishes", "name price")
      .sort({ createdAt: -1 })
      .lean();
    res.json(promos);
  })
);

// Owner only: create a discount
router.post(
  "/promos",
  requireRole("owner", "admin"),
  wrap(async (req, res) => {
    const data = parsePromoPayload(req.body);
    if (data.restaurant) await assertRestaurantOwner(data.restaurant, req.user);
    else assertAdmin(req.user); // a discount for every restaurant is a Chef's Table-level discount
    const created = await Promo.create({
      ...data,
      ownerId: String(req.user?._id || req.user?.id || ""),
    });
    const populated = await Promo.findById(created._id).populate("applicableDishes", "name price");
    res.status(201).json(populated);
  })
);

// Owner only: edit or activate/deactivate a discount
async function updatePromoHandler(req, res) {
  const promo = await Promo.findById(req.params.id);
  if (!promo) throw httpError(404, "Promo not found");
  if (promo.restaurant) await assertRestaurantOwner(promo.restaurant, req.user);
  else assertAdmin(req.user);

  const data = parsePromoPayload(req.body, promo);
  if (data.restaurant) await assertRestaurantOwner(data.restaurant, req.user);
  else assertAdmin(req.user);

  Object.assign(promo, data);
  await promo.save();
  const populated = await Promo.findById(promo._id).populate("applicableDishes", "name price");
  res.json(populated);
}

router.put("/promos/:id", requireRole("owner", "admin"), wrap(updatePromoHandler));
router.patch("/promos/:id", requireRole("owner", "admin"), wrap(updatePromoHandler));

// Owner only: delete a discount
router.delete(
  "/promos/:id",
  requireRole("owner", "admin"),
  wrap(async (req, res) => {
    const promo = await Promo.findById(req.params.id);
    if (!promo) throw httpError(404, "Promo not found");
    if (promo.restaurant) await assertRestaurantOwner(promo.restaurant, req.user);
    else assertAdmin(req.user);
    await promo.deleteOne();
    res.json({ ok: true });
  })
);

module.exports = router;

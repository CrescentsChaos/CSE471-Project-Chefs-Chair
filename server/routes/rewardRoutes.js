const router = require("express").Router();
const { Setting, Promo } = require("../models/Rewards");
const { protect, requireRole } = require("../middleware/auth");
const { asyncHandler: wrap, httpError, assertRestaurantOwner } = require("../utils/helpers");
const { getBalance, getSettings, price } = require("../services/rewards");
router.use(protect);

router.get("/me", wrap(async (req, res) => res.json({ balance: await getBalance(req.user.id), settings: await getSettings() })));
router.put("/settings", requireRole("admin"), wrap(async (req, res) =>
  res.json(await Setting.findOneAndUpdate({}, req.body, { new: true, upsert: true, runValidators: true }))));
router.post("/quote", wrap(async (req, res) => res.json(await price(req.user.id, req.body))));

router.get("/promos", wrap(async (req, res) => res.json(await Promo.find({ endDate: { $gte: new Date() } }))));
router.post("/promos", requireRole("owner", "admin"), wrap(async (req, res) => {
  const restaurant = req.body.restaurant || null;
  if (restaurant) await assertRestaurantOwner(restaurant, req.user);
  else if (req.user.role !== "admin") throw httpError(403, "Choose your restaurant");
  const endDate = new Date(`${req.body.endDate}T23:59:59`);
  res.status(201).json(await Promo.create({ ...req.body, restaurant, endDate }));
}));
router.delete("/promos/:id", requireRole("owner", "admin"), wrap(async (req, res) => {
  const promo = await Promo.findById(req.params.id);
  if (!promo) throw httpError(404, "Promo not found");
  if (promo.restaurant) await assertRestaurantOwner(promo.restaurant, req.user);
  else if (req.user.role !== "admin") throw httpError(403, "Admin only");
  await promo.deleteOne();
  res.json({ ok: true });
}));
module.exports = router;

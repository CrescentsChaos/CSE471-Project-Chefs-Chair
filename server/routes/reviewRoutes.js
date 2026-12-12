const router = require("express").Router();
const Review = require("../models/Review");
const Order = require("../models/Order");
const Reservation = require("../models/Reservation");
const Restaurant = require("../models/Restaurant");
const { protect, requireRole } = require("../middleware/auth");
const { asyncHandler: wrap, httpError, assertRestaurantOwner } = require("../utils/helpers");
const { createNotification } = require("../services/notifications");
router.use(protect);

// Only after a completed order, or an attended reservation (Chef's Table)
async function canReview(customerId, restaurant, dish) {
  const filter = { customerId, restaurant, status: "Completed", ...(dish && { "items.dish": dish }) };
  if (await Order.exists(filter)) return true;
  if (dish || !(await Restaurant.exists({ _id: restaurant, isCentral: true }))) return false;
  return !!(await Reservation.exists({ customerId, status: "Completed" }));
}

// Average = total stars / number of reviews
router.get("/", wrap(async (req, res) => {
  const { restaurantId, dishId = null } = req.query;
  const reviews = await Review.find({ restaurant: restaurantId, dish: dishId }).sort("-createdAt");
  const average = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
  res.json({ reviews, average, count: reviews.length, allowed: await canReview(req.user.id, restaurantId, dishId) });
}));

// Creates the review, or edits it if this customer already wrote one
router.post("/", requireRole("customer"), wrap(async (req, res) => {
  const { restaurantId: restaurant, dishId: dish = null, rating, comment } = req.body;
  const customerId = String(req.user.id);
  if (!(await canReview(customerId, restaurant, dish))) throw httpError(403, "You can review after a completed order or visit");
  const key = { customerId, restaurant, dish };
  const old = await Review.findOne(key);
  const review = old || new Review(key);
  await review.set({ rating, comment }).save();
  if (!old) {
    const r = await Restaurant.findById(restaurant);
    await createNotification(r?.owner || "dev-owner", { type: "new-review", title: "New review", message: `${rating}★ for ${r?.name}` });
  }
  res.json(review);
}));

router.put("/:id/reply", requireRole("owner", "admin"), wrap(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw httpError(404, "Review not found");
  await assertRestaurantOwner(review.restaurant, req.user);
  res.json(await review.set({ reply: req.body.reply }).save());
}));

router.delete("/:id", wrap(async (req, res) => {
  const mine = req.user.role === "admin" ? {} : { customerId: String(req.user.id) };
  if (!(await Review.findOneAndDelete({ _id: req.params.id, ...mine }))) throw httpError(404, "Review not found");
  res.json({ ok: true });
}));
module.exports = router;

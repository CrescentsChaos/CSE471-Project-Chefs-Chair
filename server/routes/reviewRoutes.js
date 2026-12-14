const router = require("express").Router();
const Review = require("../models/Review");
const Order = require("../models/Order");
const Reservation = require("../models/Reservation");
const Restaurant = require("../models/Restaurant");
const User = require("../models/User");
const { protect, requireRole } = require("../middleware/auth");
const { asyncHandler: wrap, httpError, assertRestaurantOwner } = require("../utils/helpers");
const { createNotification } = require("../services/notifications");

router.use(protect);

function resolveUser(req) {
  const id = String(req.user?._id || req.user?.id || req.headers["x-user-id"] || "");
  const email = req.user?.email ? String(req.user.email).trim().toLowerCase() : "";
  const name = req.user?.name ? String(req.user.name).trim() : "";
  return { id, email, name };
}

// Only after a delivered/completed order, or an attended/completed reservation (Chef's Chair)
async function canReview(user, restaurant, dish) {
  const customerId = String(user.id || "");
  const email = user.email ? String(user.email).trim().toLowerCase() : "";
  const customerMatch = email
    ? { $or: [{ customerId }, { customerEmail: email }] }
    : { customerId };

  const orderFilter = {
    ...customerMatch,
    restaurant,
    status: { $in: ["Delivered", "Completed"] },
    ...(dish && { "items.dish": dish }),
  };
  if (await Order.exists(orderFilter)) return true;
  if (dish || !(await Restaurant.exists({ _id: restaurant, isCentral: true }))) return false;
  return !!(await Reservation.exists({ ...customerMatch, status: "Completed" }));
}

// Average = total stars / number of reviews
router.get(
  "/",
  wrap(async (req, res) => {
    const { restaurantId, dishId = null } = req.query;
    const reviews = await Review.find({
      restaurant: restaurantId,
      dish: dishId || null,
    })
      .sort("-createdAt")
      .lean();

    const objectIdReviewers = [
      ...new Set(
        reviews
          .filter((r) => !r.customerName && /^[0-9a-fA-F]{24}$/.test(String(r.customerId)))
          .map((r) => String(r.customerId))
      ),
    ];
    const userDocs = objectIdReviewers.length
      ? await User.find({ _id: { $in: objectIdReviewers } }).select("name").lean()
      : [];
    const nameMap = new Map(userDocs.map((u) => [String(u._id), u.name]));
    const enriched = reviews.map((r) => ({
      ...r,
      customerName: r.customerName || nameMap.get(String(r.customerId)) || "Guest",
    }));

    const average = enriched.length
      ? enriched.reduce((s, r) => s + r.rating, 0) / enriched.length
      : 0;
    const caller = resolveUser(req);
    res.json({
      reviews: enriched,
      average,
      count: enriched.length,
      allowed: await canReview(caller, restaurantId, dishId || null),
    });
  })
);

// Creates the review, or edits it if this customer already wrote one
router.post(
  "/",
  requireRole("customer"),
  wrap(async (req, res) => {
    const { restaurantId: restaurant, dishId: dish = null, rating, comment } = req.body;
    const caller = resolveUser(req);
    const customerId = caller.id;
    if (!(await canReview(caller, restaurant, dish))) {
      throw httpError(403, "You can review after a delivered/completed order or visit");
    }
    const key = { customerId, restaurant, dish: dish || null };
    const old = await Review.findOne(key);
    const review = old || new Review(key);
    await review
      .set({
        rating,
        comment,
        customerName: caller.name || review.customerName || "",
      })
      .save();
    if (!old) {
      const r = await Restaurant.findById(restaurant);
      await createNotification(r?.owner ? String(r.owner) : "dev-owner", {
        type: "new-review",
        title: "New review",
        message: `${rating}★ for ${r?.name || "your restaurant"}`,
      }).catch(() => {});
    }
    res.json(review);
  })
);

router.put(
  "/:id/reply",
  requireRole("owner", "admin"),
  wrap(async (req, res) => {
    const review = await Review.findById(req.params.id);
    if (!review) throw httpError(404, "Review not found");
    await assertRestaurantOwner(review.restaurant, req.user);
    res.json(await review.set({ reply: req.body.reply }).save());
  })
);

router.delete(
  "/:id",
  wrap(async (req, res) => {
    const caller = resolveUser(req);
    const mine = req.user.role === "admin" ? {} : { customerId: caller.id };
    if (!(await Review.findOneAndDelete({ _id: req.params.id, ...mine }))) {
      throw httpError(404, "Review not found");
    }
    res.json({ ok: true });
  })
);

module.exports = router;

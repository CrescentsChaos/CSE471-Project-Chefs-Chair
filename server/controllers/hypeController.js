const Dish = require("../models/Dish");
const MenuCategory = require("../models/MenuCategory");
const Restaurant = require("../models/Restaurant");
const Order = require("../models/Order");
const Review = require("../models/Review");
const Favorite = require("../models/Favorite");
const User = require("../models/User");
const { verifyAuthToken } = require("../middleware/auth");
const { asyncHandler, httpError } = require("../utils/helpers");

function readOptionalUserId(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    try {
      const payload = verifyAuthToken(authHeader.slice(7).trim());
      if (payload?.id) return String(payload.id);
    } catch {
      /* ignore invalid optional bearer token */
    }
  }
  return req.headers["x-user-id"] ? String(req.headers["x-user-id"]) : null;
}

function summarizeReviews(list, userNameMap) {
  const reviewCount = list.length;
  if (!reviewCount) {
    return { averageRating: 0, avgRating: 0, reviewCount: 0, reviews: [], recentReviews: [] };
  }
  const totalStars = list.reduce((sum, r) => sum + Number(r.rating || 0), 0);
  const averageRating = Math.round((totalStars / reviewCount) * 10) / 10;
  const reviews = list.slice(0, 6).map((r) => ({
    _id: r._id,
    customerId: r.customerId,
    customerName: r.customerName || userNameMap.get(String(r.customerId)) || "Verified Guest",
    rating: r.rating,
    comment: r.comment || "",
    reply: r.reply || "",
    createdAt: r.createdAt,
  }));
  return {
    averageRating,
    avgRating: averageRating,
    reviewCount,
    reviews,
    recentReviews: reviews,
  };
}

// GET /api/hype   (trending dishes, specials, and personalized dish & restaurant suggestions)
exports.getHypeBoard = asyncHandler(async (req, res) => {
  const userId = readOptionalUserId(req);

  const [
    restaurants,
    dishes,
    categories,
    orderTotals,
    allReviews,
    customerOrders,
    customerFavorites,
  ] = await Promise.all([
    Restaurant.find({ isCentral: { $ne: true } })
      .select("name location cuisineType logo")
      .lean(),
    Dish.find({ isAvailable: true }).lean(),
    MenuCategory.find().select("name").lean(),
    Order.aggregate([
      { $match: { status: { $nin: ["Cancelled", "Declined"] } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.dish",
          totalOrders: { $sum: "$items.quantity" },
          orderCount: { $sum: 1 },
        },
      },
    ]),
    Review.find().sort({ createdAt: -1 }).lean(),
    userId
      ? Order.find({ customerId: userId, status: { $nin: ["Cancelled", "Declined"] } })
          .select("restaurant items")
          .lean()
      : Promise.resolve([]),
    userId ? Favorite.find({ customerId: userId }).lean() : Promise.resolve([]),
  ]);

  // Resolve reviewer display names for reviews saved with customerId only
  const objectIdReviewers = [
    ...new Set(
      allReviews
        .filter((r) => !r.customerName && /^[0-9a-fA-F]{24}$/.test(String(r.customerId)))
        .map((r) => String(r.customerId))
    ),
  ];
  const userDocs = objectIdReviewers.length
    ? await User.find({ _id: { $in: objectIdReviewers } }).select("name").lean()
    : [];
  const userNameMap = new Map(userDocs.map((u) => [String(u._id), u.name]));

  const restaurantMap = new Map(restaurants.map((r) => [String(r._id), r]));
  const categoryMap = new Map(categories.map((c) => [String(c._id), c.name]));
  const orderMap = new Map(orderTotals.map((o) => [String(o._id), o.totalOrders || 0]));

  const reviewsByDish = new Map();
  const restDirectReviews = new Map(); // dish === null
  const restAllReviews = new Map();
  for (const rev of allReviews) {
    const rId = String(rev.restaurant);
    if (!restAllReviews.has(rId)) restAllReviews.set(rId, []);
    restAllReviews.get(rId).push(rev);

    if (rev.dish) {
      const dId = String(rev.dish);
      if (!reviewsByDish.has(dId)) reviewsByDish.set(dId, []);
      reviewsByDish.get(dId).push(rev);
    } else {
      if (!restDirectReviews.has(rId)) restDirectReviews.set(rId, []);
      restDirectReviews.get(rId).push(rev);
    }
  }

  const enrichedDishes = dishes
    .filter((d) => restaurantMap.has(String(d.restaurant)))
    .map((d) => {
      const rest = restaurantMap.get(String(d.restaurant));
      const ratingSummary = summarizeReviews(reviewsByDish.get(String(d._id)) || [], userNameMap);
      const totalOrders = orderMap.get(String(d._id)) || 0;
      return {
        _id: d._id,
        name: d.name,
        description: d.description,
        price: d.price,
        image: d.image,
        dietaryTags: d.dietaryTags || [],
        specialType: d.specialType || "none",
        isSpecial: Boolean(d.specialType && d.specialType !== "none"),
        category: d.category,
        categoryName: categoryMap.get(String(d.category)) || "",
        restaurant: {
          _id: rest._id,
          name: rest.name,
          location: rest.location,
          cuisineType: rest.cuisineType || "",
        },
        totalOrders,
        ...ratingSummary,
        createdAt: d.createdAt,
      };
    });

  // 1. Trending Dishes: sorted descending by totalOrders, then averageRating / reviewCount
  const trendingDishes = [...enrichedDishes]
    .sort(
      (a, b) =>
        b.totalOrders - a.totalOrders ||
        b.averageRating - a.averageRating ||
        b.reviewCount - a.reviewCount ||
        new Date(b.createdAt) - new Date(a.createdAt)
    )
    .slice(0, 12)
    .map((dish, idx) => ({ ...dish, rank: idx + 1 }));

  // 2. Specials: dishes marked daily or seasonal special
  const specials = enrichedDishes
    .filter((d) => d.isSpecial)
    .sort((a, b) => b.totalOrders - a.totalOrders || b.averageRating - a.averageRating);

  // 3. Personalized Suggestions (order history + favorites + real Review summaries)
  const orderedDishIds = new Set();
  const preferredRestaurantIds = new Set();
  const preferredCuisines = new Set();
  const preferredCategories = new Set();
  const favoriteDishIds = new Set();
  const favoriteRestaurantIds = new Set();

  const dishLookup = new Map(enrichedDishes.map((d) => [String(d._id), d]));

  for (const ord of customerOrders) {
    const restId = String(ord.restaurant);
    preferredRestaurantIds.add(restId);
    const rest = restaurantMap.get(restId);
    if (rest?.cuisineType) preferredCuisines.add(rest.cuisineType.toLowerCase());

    for (const item of ord.items || []) {
      const dId = String(item.dish);
      orderedDishIds.add(dId);
      const found = dishLookup.get(dId);
      if (found?.categoryName) preferredCategories.add(found.categoryName.toLowerCase());
    }
  }

  for (const fav of customerFavorites) {
    if (fav.kind === "dish" && fav.dish) {
      const dId = String(fav.dish);
      favoriteDishIds.add(dId);
      const found = dishLookup.get(dId);
      if (found) {
        preferredRestaurantIds.add(String(found.restaurant._id));
        if (found.restaurant.cuisineType) {
          preferredCuisines.add(found.restaurant.cuisineType.toLowerCase());
        }
        if (found.categoryName) preferredCategories.add(found.categoryName.toLowerCase());
      }
    }
    if (fav.kind === "restaurant" && fav.restaurant) {
      const rId = String(fav.restaurant);
      favoriteRestaurantIds.add(rId);
      preferredRestaurantIds.add(rId);
      const rest = restaurantMap.get(rId);
      if (rest?.cuisineType) preferredCuisines.add(rest.cuisineType.toLowerCase());
    }
  }

  const hasHistory =
    orderedDishIds.size > 0 || favoriteDishIds.size > 0 || favoriteRestaurantIds.size > 0;

  const freshPool = enrichedDishes.filter((d) => !orderedDishIds.has(String(d._id)));
  const dishCandidates = freshPool.length >= 4 ? freshPool : enrichedDishes;

  const recommendedDishes = [...dishCandidates]
    .map((d) => {
      let score = d.totalOrders * 2 + d.averageRating * 5 + (d.isSpecial ? 4 : 0);
      const reasons = [];
      if (favoriteDishIds.has(String(d._id))) {
        score += 30;
        reasons.push("Saved favorite");
      }
      if (favoriteRestaurantIds.has(String(d.restaurant._id))) {
        score += 20;
        reasons.push("Favorite restaurant");
      } else if (preferredRestaurantIds.has(String(d.restaurant._id))) {
        score += 12;
        reasons.push("From a restaurant you ordered from");
      }
      if (
        d.restaurant.cuisineType &&
        preferredCuisines.has(d.restaurant.cuisineType.toLowerCase())
      ) {
        score += 10;
        if (!reasons.length) reasons.push(`Matches ${d.restaurant.cuisineType} taste`);
      }
      if (d.categoryName && preferredCategories.has(d.categoryName.toLowerCase())) {
        score += 6;
      }
      if (reasons.length === 0) {
        reasons.push(d.totalOrders > 0 ? "Popular at Chef's Chair" : "Chef's Chair pick");
      }
      return { ...d, score, reason: reasons[0] };
    })
    .sort((a, b) => b.score - a.score || b.totalOrders - a.totalOrders)
    .slice(0, 8);

  const restOrderTotals = new Map();
  for (const d of enrichedDishes) {
    const rId = String(d.restaurant._id);
    restOrderTotals.set(rId, (restOrderTotals.get(rId) || 0) + d.totalOrders);
  }

  const recommendedRestaurants = restaurants
    .map((r) => {
      const rId = String(r._id);
      const totalOrders = restOrderTotals.get(rId) || 0;
      const direct = restDirectReviews.get(rId) || [];
      const reviewSource = direct.length > 0 ? direct : restAllReviews.get(rId) || [];
      const ratingSummary = summarizeReviews(reviewSource, userNameMap);

      let score = totalOrders + ratingSummary.averageRating * 4;
      let reason = "Popular partner kitchen";

      if (favoriteRestaurantIds.has(rId)) {
        score += 25;
        reason = "Your favorite restaurant";
      } else if (r.cuisineType && preferredCuisines.has(r.cuisineType.toLowerCase())) {
        score += 15;
        reason = `Matches ${r.cuisineType} you enjoy`;
      } else if (preferredRestaurantIds.has(rId)) {
        score += 10;
        reason = "Ordered previously";
      }
      return {
        ...r,
        totalOrders,
        ...ratingSummary,
        reason,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  res.json({
    trendingDishes,
    specials,
    suggestions: {
      basis: hasHistory
        ? "Personalized from your order history & saved favorites"
        : "Popular picks across Chef's Chair (order or favorite dishes to personalize)",
      recommendedDishes,
      recommendedRestaurants,
    },
    favorites: {
      dishIds: [...favoriteDishIds],
      restaurantIds: [...favoriteRestaurantIds],
    },
  });
});

// POST /api/hype/reviews   (upserts a 1-5 star review matching Review unique index)
exports.addDishReview = asyncHandler(async (req, res) => {
  const { dishId, rating, comment } = req.body;
  if (!dishId) throw httpError(400, "dishId is required");
  const numRating = Number(rating);
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    throw httpError(400, "rating must be a whole number between 1 and 5");
  }

  const dish = await Dish.findById(dishId).select("restaurant name").lean();
  if (!dish) throw httpError(404, "Dish not found");

  const customerName = req.user.name || String(req.body.customerName || "Customer").trim();
  const review = await Review.findOneAndUpdate(
    {
      customerId: String(req.user.id),
      restaurant: dish.restaurant,
      dish: dish._id,
    },
    {
      customerName,
      rating: numRating,
      comment: comment ? String(comment).trim().slice(0, 400) : "",
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );

  res.status(201).json(review);
});

// GET /api/hype/favorites   (customer)
exports.getMyFavorites = asyncHandler(async (req, res) => {
  const list = await Favorite.find({ customerId: String(req.user.id) }).lean();
  res.json(list);
});

// POST /api/hype/favorites/toggle   (customer toggles favorite dish or restaurant)
exports.toggleFavorite = asyncHandler(async (req, res) => {
  const { kind, dishId, restaurantId } = req.body;
  if (!["dish", "restaurant"].includes(kind)) {
    throw httpError(400, "kind must be 'dish' or 'restaurant'");
  }

  const query = {
    customerId: String(req.user.id),
    kind,
    dish: kind === "dish" ? dishId : null,
    restaurant: kind === "restaurant" ? restaurantId : null,
  };
  if (kind === "dish" && !dishId) throw httpError(400, "dishId is required");
  if (kind === "restaurant" && !restaurantId) throw httpError(400, "restaurantId is required");

  const existing = await Favorite.findOne(query);
  if (existing) {
    await existing.deleteOne();
    return res.json({ favorited: false, kind, targetId: kind === "dish" ? dishId : restaurantId });
  }

  await Favorite.create(query);
  res.status(201).json({ favorited: true, kind, targetId: kind === "dish" ? dishId : restaurantId });
});

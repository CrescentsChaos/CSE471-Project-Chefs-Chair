const MenuCategory = require('../models/MenuCategory');
const Dish = require('../models/Dish');
const Restaurant = require('../models/Restaurant');
const { asyncHandler, httpError, assertRestaurantOwner } = require('../utils/helpers');

// Builds [{ ...category, dishes: [...] }] for one restaurant.
// onlyAvailable = true  -> customer view (hides unavailable dishes and empty categories)
// onlyAvailable = false -> owner view (shows everything)
async function buildMenu(restaurantId, onlyAvailable) {
  const dishFilter = { restaurant: restaurantId };
  if (onlyAvailable) dishFilter.isAvailable = true;

  const [categories, dishes] = await Promise.all([
    MenuCategory.find({ restaurant: restaurantId }).sort({ sortOrder: 1, createdAt: 1 }).lean(),
    Dish.find(dishFilter).sort({ createdAt: 1 }).lean(),
  ]);

  const menu = categories.map((cat) => ({
    ...cat,
    dishes: dishes.filter((d) => String(d.category) === String(cat._id)),
  }));
  return onlyAvailable ? menu.filter((c) => c.dishes.length > 0) : menu;
}

// GET /api/restaurants/:restaurantId/menu   (public - customers)
exports.getPublicMenu = asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findById(req.params.restaurantId).lean();
  if (!restaurant) throw httpError(404, 'Restaurant not found');
  const categories = await buildMenu(restaurant._id, true);
  res.json({ restaurant: { _id: restaurant._id, name: restaurant.name }, categories });
});

// GET /api/restaurants/:restaurantId/menu/manage   (owner - sees unavailable dishes too)
exports.getOwnerMenu = asyncHandler(async (req, res) => {
  const restaurant = await assertRestaurantOwner(req.params.restaurantId, req.user);
  const categories = await buildMenu(restaurant._id, false);
  res.json({ restaurant: { _id: restaurant._id, name: restaurant.name }, categories });
});

// GET /api/restaurants/:restaurantId/specials   (public - for Hype Board / favourites notifications later)
exports.getSpecials = asyncHandler(async (req, res) => {
  const specials = await Dish.find({
    restaurant: req.params.restaurantId,
    isAvailable: true,
    specialType: { $ne: 'none' },
  }).lean();
  res.json(specials);
});

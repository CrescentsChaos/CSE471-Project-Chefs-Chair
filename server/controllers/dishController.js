const Dish = require('../models/Dish');
const MenuCategory = require('../models/MenuCategory');
const { SPECIAL_TYPES } = require('../models/Dish');
const { asyncHandler, httpError, assertRestaurantOwner, deleteImageFile, parseTags } = require('../utils/helpers');

// Check that the category exists and belongs to the same restaurant
async function assertCategoryInRestaurant(categoryId, restaurantId) {
  const category = await MenuCategory.findById(categoryId);
  if (!category || String(category.restaurant) !== String(restaurantId)) {
    throw httpError(400, 'Choose a category from this restaurant');
  }
}

// POST /api/restaurants/:restaurantId/dishes   (multipart/form-data, optional "image" file)
exports.createDish = asyncHandler(async (req, res) => {
  const { restaurantId } = req.params;
  try {
    await assertRestaurantOwner(restaurantId, req.user);
    await assertCategoryInRestaurant(req.body.category, restaurantId);

    const { name, description, price, category, isAvailable, specialType } = req.body;
    const dish = await Dish.create({
      restaurant: restaurantId,
      category,
      name,
      description,
      price,
      dietaryTags: parseTags(req.body.dietaryTags),
      isAvailable: isAvailable === undefined ? true : isAvailable === 'true' || isAvailable === true,
      specialType: specialType || 'none',
      image: req.file ? `/uploads/${req.file.filename}` : '',
    });
    res.status(201).json(dish);
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`); // don't keep orphan upload
    throw err;
  }
});

// PUT /api/dishes/:id   (multipart/form-data; send "image" only if you want to replace it)
exports.updateDish = asyncHandler(async (req, res) => {
  try {
    const dish = await Dish.findById(req.params.id);
    if (!dish) throw httpError(404, 'Dish not found');
    await assertRestaurantOwner(dish.restaurant, req.user);

    const b = req.body;
    if (b.category !== undefined && String(b.category) !== String(dish.category)) {
      await assertCategoryInRestaurant(b.category, dish.restaurant);
      dish.category = b.category;
    }
    if (b.name !== undefined) dish.name = b.name;
    if (b.description !== undefined) dish.description = b.description;
    if (b.price !== undefined) dish.price = b.price;
    if (b.dietaryTags !== undefined) dish.dietaryTags = parseTags(b.dietaryTags);
    if (b.isAvailable !== undefined) dish.isAvailable = b.isAvailable === 'true' || b.isAvailable === true;
    if (b.specialType !== undefined) dish.specialType = b.specialType;
    if (b.removeImage === 'true') {
      deleteImageFile(dish.image);
      dish.image = '';
    }
    if (req.file) {
      deleteImageFile(dish.image); // remove the old picture
      dish.image = `/uploads/${req.file.filename}`;
    }

    await dish.save();
    res.json(dish);
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
    throw err;
  }
});

// DELETE /api/dishes/:id
exports.deleteDish = asyncHandler(async (req, res) => {
  const dish = await Dish.findById(req.params.id);
  if (!dish) throw httpError(404, 'Dish not found');
  await assertRestaurantOwner(dish.restaurant, req.user);

  deleteImageFile(dish.image);
  await dish.deleteOne();
  res.json({ message: 'Dish deleted' });
});

// PATCH /api/dishes/:id/availability   body: { isAvailable: true|false }  (omit to toggle)
exports.setAvailability = asyncHandler(async (req, res) => {
  const dish = await Dish.findById(req.params.id);
  if (!dish) throw httpError(404, 'Dish not found');
  await assertRestaurantOwner(dish.restaurant, req.user);

  dish.isAvailable = req.body.isAvailable === undefined ? !dish.isAvailable : Boolean(req.body.isAvailable);
  await dish.save();
  res.json(dish);
});

// PATCH /api/dishes/:id/special  and  PATCH /api/restaurants/:restaurantId/dishes/:id/special
exports.setSpecial = asyncHandler(async (req, res) => {
  const dish = await Dish.findById(req.params.id);
  if (!dish) throw httpError(404, 'Dish not found');
  await assertRestaurantOwner(dish.restaurant, req.user);

  const requested = req.body.specialType;
  if (requested !== undefined) {
    if (!SPECIAL_TYPES.includes(requested)) throw httpError(400, 'specialType must be none, daily or seasonal');
    dish.specialType = requested;
  } else {
    dish.specialType = dish.specialType === 'none' ? 'daily' : 'none';
  }
  await dish.save();
  res.json(dish);
});

// GET /api/dishes/:id   (public - handy for the Hype Board / cart modules later)
exports.getDish = asyncHandler(async (req, res) => {
  const dish = await Dish.findById(req.params.id).populate('category', 'name');
  if (!dish || !dish.isAvailable) throw httpError(404, 'Dish not found');
  res.json(dish);
});

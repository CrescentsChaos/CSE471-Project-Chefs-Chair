const MenuCategory = require('../models/MenuCategory');
const Dish = require('../models/Dish');
const { asyncHandler, httpError, assertRestaurantOwner, deleteImageFile } = require('../utils/helpers');

// POST /api/restaurants/:restaurantId/categories
exports.createCategory = asyncHandler(async (req, res) => {
  const { restaurantId } = req.params;
  await assertRestaurantOwner(restaurantId, req.user);

  const { name, description, sortOrder } = req.body;
  const category = await MenuCategory.create({ restaurant: restaurantId, name, description, sortOrder });
  res.status(201).json(category);
});

// PUT /api/categories/:id
exports.updateCategory = asyncHandler(async (req, res) => {
  const category = await MenuCategory.findById(req.params.id);
  if (!category) throw httpError(404, 'Category not found');
  await assertRestaurantOwner(category.restaurant, req.user);

  const { name, description, sortOrder } = req.body;
  if (name !== undefined) category.name = name;
  if (description !== undefined) category.description = description;
  if (sortOrder !== undefined) category.sortOrder = sortOrder;
  await category.save();
  res.json(category);
});

// DELETE /api/categories/:id  (also deletes every dish inside it)
exports.deleteCategory = asyncHandler(async (req, res) => {
  const category = await MenuCategory.findById(req.params.id);
  if (!category) throw httpError(404, 'Category not found');
  await assertRestaurantOwner(category.restaurant, req.user);

  const dishes = await Dish.find({ category: category._id });
  dishes.forEach((d) => deleteImageFile(d.image));
  await Dish.deleteMany({ category: category._id });
  await category.deleteOne();
  res.json({ message: 'Category and its dishes deleted' });
});

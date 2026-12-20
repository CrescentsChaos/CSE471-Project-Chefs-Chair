const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const upload = require('../middleware/upload');
const menu = require('../controllers/menuController');
const category = require('../controllers/categoryController');
const dish = require('../controllers/dishController');

const router = express.Router();
const ownerOnly = [protect, requireRole('owner', 'admin')];

// ---- Customer / public ----
router.get('/restaurants/:restaurantId/menu', menu.getPublicMenu);
router.get('/restaurants/:restaurantId/specials', menu.getSpecials);
router.get('/dishes/:id', dish.getDish);

// ---- Owner: whole menu ----
router.get('/restaurants/:restaurantId/menu/manage', ...ownerOnly, menu.getOwnerMenu);

// ---- Owner: categories ----
router.post('/restaurants/:restaurantId/categories', ...ownerOnly, category.createCategory);
router.put('/categories/:id', ...ownerOnly, category.updateCategory);
router.delete('/categories/:id', ...ownerOnly, category.deleteCategory);

// ---- Owner: dishes ----
router.post('/restaurants/:restaurantId/dishes', ...ownerOnly, ...upload, dish.createDish);
router.put('/dishes/:id', ...ownerOnly, ...upload, dish.updateDish);
router.delete('/dishes/:id', ...ownerOnly, dish.deleteDish);
router.patch('/dishes/:id/availability', ...ownerOnly, dish.setAvailability);
router.patch('/dishes/:id/special', ...ownerOnly, dish.setSpecial);
router.patch('/restaurants/:restaurantId/dishes/:id/special', ...ownerOnly, dish.setSpecial);

module.exports = router;

const mongoose = require('mongoose');

const DIETARY_TAGS = ['vegetarian', 'vegan', 'halal', 'gluten-free', 'dairy-free', 'nut-free', 'spicy'];
const SPECIAL_TYPES = ['none', 'daily', 'seasonal'];

const dishSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuCategory', required: true, index: true },
    name: { type: String, required: [true, 'Dish name is required'], trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    price: { type: Number, required: [true, 'Price is required'], min: [0, 'Price cannot be negative'] },
    image: { type: String, default: '' }, // e.g. "/uploads/dish-123.jpg"
    dietaryTags: { type: [String], enum: DIETARY_TAGS, default: [] },
    isAvailable: { type: Boolean, default: true }, // owner can hide temporarily
    specialType: { type: String, enum: SPECIAL_TYPES, default: 'none' }, // daily / seasonal special
  },
  { timestamps: true }
);

module.exports = mongoose.model('Dish', dishSchema);
module.exports.DIETARY_TAGS = DIETARY_TAGS;
module.exports.SPECIAL_TYPES = SPECIAL_TYPES;

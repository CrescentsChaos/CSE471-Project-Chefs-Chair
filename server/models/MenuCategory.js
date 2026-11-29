const mongoose = require('mongoose');

const menuCategorySchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
    name: { type: String, required: [true, 'Category name is required'], trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 200, default: '' },
    sortOrder: { type: Number, default: 0 }, // lower number shows first
  },
  { timestamps: true }
);

// Same restaurant cannot have two categories with the same name
menuCategorySchema.index({ restaurant: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('MenuCategory', menuCategorySchema);

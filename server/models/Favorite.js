const mongoose = require("mongoose");

const favoriteSchema = new mongoose.Schema(
  {
    customerId: { type: String, required: true, index: true },
    kind: { type: String, enum: ["dish", "restaurant"], required: true },
    dish: { type: mongoose.Schema.Types.ObjectId, ref: "Dish", default: null },
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", default: null },
  },
  { timestamps: true }
);

favoriteSchema.index({ customerId: 1, kind: 1, dish: 1, restaurant: 1 }, { unique: true });

module.exports = mongoose.model("Favorite", favoriteSchema);

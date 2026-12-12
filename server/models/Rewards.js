const { Schema, model } = require("mongoose");
const id = { type: Schema.Types.ObjectId, default: null };
// Admin rates (only one document)
exports.Setting = model("RewardSetting", new Schema({
  pointsPer100Taka: { type: Number, default: 10, min: 0 },
  pointsPerVisit: { type: Number, default: 20, min: 0 },
  takaPer100Points: { type: Number, default: 10, min: 0 },
}));
// restaurant = null means all restaurants. Empty code = applied automatically
exports.Promo = model("Promo", new Schema({
  restaurant: id,
  code: { type: String, uppercase: true, trim: true, default: "" },
  percent: { type: Number, required: true, min: 1, max: 100 },
  minOrder: { type: Number, default: 0, min: 0 },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
}));
// Discount used on one order
exports.Redemption = model("Redemption", new Schema({
  order: id, customerId: String, subtotal: Number, promoDiscount: Number, pointsUsed: Number, pointsDiscount: Number,
}, { timestamps: true }));

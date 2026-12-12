const { Schema, model } = require("mongoose");
const s = new Schema({
  restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true },
  dish: { type: Schema.Types.ObjectId, ref: "Dish", default: null }, // null = restaurant review
  customerId: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, trim: true, maxlength: 300, default: "" },
  reply: { type: String, trim: true, maxlength: 300, default: "" },
}, { timestamps: true });
s.index({ customerId: 1, restaurant: 1, dish: 1 }, { unique: true });
module.exports = model("Review", s);

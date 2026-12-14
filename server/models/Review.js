const { Schema, model } = require("mongoose");

const reviewSchema = new Schema(
  {
    restaurant: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    dish: { type: Schema.Types.ObjectId, ref: "Dish", default: null, index: true }, // null = restaurant review
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, trim: true, maxlength: 80, default: "" },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 400, default: "" },
    reply: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { timestamps: true }
);

reviewSchema.index({ customerId: 1, restaurant: 1, dish: 1 }, { unique: true });

module.exports = model("Review", reviewSchema);

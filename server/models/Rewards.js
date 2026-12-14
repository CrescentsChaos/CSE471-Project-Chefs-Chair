const { Schema, model } = require("mongoose");
const id = { type: Schema.Types.ObjectId, default: null };

// Loyalty & point conversion rates configured by Restaurant Owners (singleton document)
exports.Setting = model(
  "RewardSetting",
  new Schema({
    pointsPer100Taka: { type: Number, default: 10, min: 0 },
    pointsPerVisit: { type: Number, default: 20, min: 0 },
    takaPer100Points: { type: Number, default: 10, min: 0 },
  })
);

// restaurant = null means all partner restaurants. Empty code = applied automatically.
// applicableDishes = [] means all dishes in the eligible restaurant(s).
exports.Promo = model(
  "Promo",
  new Schema(
    {
      restaurant: { ...id, ref: "Restaurant" },
      ownerId: { type: String, default: "" },
      code: { type: String, uppercase: true, trim: true, default: "" },
      discountType: { type: String, enum: ["percent", "flat"], default: "percent" },
      percent: { type: Number, default: 0, min: 0, max: 100 },
      flatAmount: { type: Number, default: 0, min: 0 },
      minOrder: { type: Number, default: 0, min: 0 },
      applicableDishes: { type: [{ type: Schema.Types.ObjectId, ref: "Dish" }], default: [] },
      isActive: { type: Boolean, default: true },
      startDate: { type: Date, required: true },
      endDate: { type: Date, required: true },
    },
    { timestamps: true }
  )
);

// Discount & points used on one order
exports.Redemption = model(
  "Redemption",
  new Schema(
    {
      order: { ...id, ref: "Order" },
      customerId: String,
      promoCode: { type: String, default: "" },
      subtotal: Number,
      promoDiscount: Number,
      pointsUsed: Number,
      pointsDiscount: Number,
    },
    { timestamps: true }
  )
);

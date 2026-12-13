const mongoose = require("mongoose");

const PLAN_FREQUENCIES = ["daily", "weekdays", "weekly_custom"];
const PLAN_STATUSES = ["Active", "Paused", "Cancelled", "Completed"];

const planItemSchema = new mongoose.Schema(
  {
    dish: { type: mongoose.Schema.Types.ObjectId, ref: "Dish", required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    specialInstructions: { type: String, trim: true, maxlength: 200, default: "" },
  },
  { _id: false }
);

const recurringOrderPlanSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, trim: true, lowercase: true },
    customerPhone: { type: String, trim: true, default: "" },
    items: { type: [planItemSchema], validate: [(v) => v.length > 0, "A recurring plan needs at least one dish"] },
    total: { type: Number, required: true, min: 0 },
    deliveryAddress: { type: String, trim: true, default: "" },
    deliveryAddressId: { type: mongoose.Schema.Types.ObjectId, ref: "Address", default: null },
    deliveryLatitude: { type: Number, default: null },
    deliveryLongitude: { type: Number, default: null },
    distanceKm: { type: Number, default: null },
    subtotal: { type: Number, default: null, min: 0 },
    deliveryFee: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, maxlength: 300, default: "" },
    frequency: { type: String, enum: PLAN_FREQUENCIES, required: true },
    daysOfWeek: {
      type: [Number],
      default: [],
      validate: [(arr) => arr.every((d) => Number.isInteger(d) && d >= 0 && d <= 6), "daysOfWeek must be integers 0-6"],
    },
    timeSlot: { type: String, required: true },
    slotStartTime: { type: String, required: true },
    slotEndTime: { type: String, required: true },
    startDate: { type: String, required: true, match: [/^\d{4}-\d{2}-\d{2}$/, "startDate must be YYYY-MM-DD"] },
    endDate: { type: String, default: "" },
    occurrenceCount: { type: Number, min: 1, default: null },
    status: { type: String, enum: PLAN_STATUSES, default: "Active" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("RecurringOrderPlan", recurringOrderPlanSchema);
module.exports.PLAN_FREQUENCIES = PLAN_FREQUENCIES;
module.exports.PLAN_STATUSES = PLAN_STATUSES;

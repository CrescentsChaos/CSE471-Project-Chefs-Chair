const mongoose = require("mongoose");

const ORDER_STATUSES = ["Pending", "Confirmed", "Declined", "Cancelled", "Completed"];
const FULFILLMENTS = ["delivery", "pickup"]; // delivery = brought to the seat at Chef's Table

const orderItemSchema = new mongoose.Schema(
  {
    dish: { type: mongoose.Schema.Types.ObjectId, ref: "Dish", required: true },
    name: { type: String, required: true }, // snapshot, so later menu edits don't change old orders
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", default: null }, // the seat (delivery only)
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, trim: true, lowercase: true },
    customerPhone: { type: String, trim: true, default: "" },
    fulfillment: { type: String, enum: FULFILLMENTS, required: true },
    items: { type: [orderItemSchema], validate: [(v) => v.length > 0, "An order needs at least one dish"] },
    total: { type: Number, required: true, min: 0 },
    notes: { type: String, trim: true, maxlength: 300, default: "" },
    status: { type: String, enum: ORDER_STATUSES, default: "Pending" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Order", orderSchema);
module.exports.ORDER_STATUSES = ORDER_STATUSES;
module.exports.FULFILLMENTS = FULFILLMENTS;

const mongoose = require("mongoose");

const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Preparing",
  "Ready",
  "Out for Delivery",
  "Delivered",
  "Completed",
  "Declined",
  "Cancelled",
];
const FULFILLMENTS = ["dine-in", "takeaway", "pickup", "delivery"]; // delivery = brought to seat or delivery address
const DELIVERY_TYPES = ["asap", "scheduled"];
const CALENDAR_SYNC_STATUSES = ["not_applicable", "synced", "pending_oauth", "failed"];

const orderItemSchema = new mongoose.Schema(
  {
    dish: { type: mongoose.Schema.Types.ObjectId, ref: "Dish", required: true },
    name: { type: String, required: true }, // snapshot, so later menu edits don't change old orders
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    specialInstructions: { type: String, trim: true, maxlength: 200, default: "" },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", default: null }, // optional linked seat
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, trim: true, lowercase: true },
    customerPhone: { type: String, trim: true, default: "" },
    fulfillment: { type: String, enum: FULFILLMENTS, required: true },
    deliveryType: { type: String, enum: DELIVERY_TYPES, default: "asap" },
    scheduledDate: {
      type: String,
      default: null,
      index: true,
      required: [
        function () {
          return this.deliveryType === "scheduled";
        },
        "scheduledDate is required for scheduled deliveries",
      ],
    },
    scheduledTimeSlot: { type: String, default: null },
    slotStartTime: { type: String, default: null },
    slotEndTime: { type: String, default: null },
    deliveryAddress: { type: String, trim: true, default: "" },
    deliveryAddressId: { type: mongoose.Schema.Types.ObjectId, ref: "Address", default: null }, // saved address it was placed with
    deliveryLatitude: { type: Number, default: null },
    deliveryLongitude: { type: Number, default: null },
    distanceKm: { type: Number, default: null }, // restaurant -> delivery address (straight line)
    subtotal: { type: Number, default: null, min: 0 }, // dishes only; total = subtotal + deliveryFee
    deliveryFee: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 }, // promo + reward points; total = subtotal + deliveryFee - discount
    cutoffAt: { type: Date, default: null },
    recurringPlan: { type: mongoose.Schema.Types.ObjectId, ref: "RecurringOrderPlan", default: null, index: true },
    googleCalendarEventId: { type: String, default: null },
    googleCalendarHtmlLink: { type: String, default: null },
    calendarSyncStatus: { type: String, enum: CALENDAR_SYNC_STATUSES, default: "not_applicable" },
    items: { type: [orderItemSchema], validate: [(v) => v.length > 0, "An order needs at least one dish"] },
    total: { type: Number, required: true, min: 0 },
    notes: { type: String, trim: true, maxlength: 300, default: "" },
    status: { type: String, enum: ORDER_STATUSES, default: "Pending" },
  },
  { timestamps: true }
);

orderSchema.index({ restaurant: 1, deliveryType: 1, scheduledDate: 1, slotStartTime: 1, status: 1 });

module.exports = mongoose.model("Order", orderSchema);
module.exports.ORDER_STATUSES = ORDER_STATUSES;
module.exports.FULFILLMENTS = FULFILLMENTS;
module.exports.DELIVERY_TYPES = DELIVERY_TYPES;
module.exports.CALENDAR_SYNC_STATUSES = CALENDAR_SYNC_STATUSES;

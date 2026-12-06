const mongoose = require("mongoose");
const { SEATING_AREAS } = require("./Restaurant");

const RESERVATION_STATUSES = [
  "Pending",
  "Confirmed",
  "Declined",
  "Cancelled",
  "Checked-In",
  "Completed",
];

const ACTIVE_RESERVATION_STATUSES = ["Pending", "Confirmed", "Checked-In"];
const MODIFIABLE_STATUSES = ["Pending", "Confirmed"];
const OWNER_ALLOWED_STATUSES = ["Confirmed", "Declined", "Checked-In", "Completed"];

const reservationSchema = new mongoose.Schema(
  {
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    customerName: {
      type: String,
      required: [true, "Customer name is required"],
      trim: true,
    },
    customerPhone: {
      type: String,
      trim: true,
      default: "",
    },
    customerEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    date: {
      type: String,
      required: [true, "Reservation date is required"],
      index: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"],
    },
    startTime: {
      type: String,
      required: [true, "Start time is required"],
      match: [/^([01]\d|2[0-3]):[0-5]\d$/, "Start time must be in HH:mm format"],
    },
    endTime: {
      type: String,
      required: [true, "End time is required"],
      match: [/^([01]\d|2[0-3]):[0-5]\d$/, "End time must be in HH:mm format"],
    },
    partySize: {
      type: Number,
      required: [true, "Party size is required"],
      min: [1, "Party size must be at least 1"],
    },
    seatingPreference: {
      type: String,
      enum: SEATING_AREAS,
      required: [true, "Seating preference is required"],
    },
    tableId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    tableLabel: {
      type: String,
      required: true,
      trim: true,
    },
    specialRequests: {
      type: String,
      trim: true,
      maxlength: [300, "Special requests cannot exceed 300 characters"],
      default: "",
    },
    status: {
      type: String,
      enum: RESERVATION_STATUSES,
      default: "Pending",
    },
  },
  { timestamps: true }
);

reservationSchema.index({ restaurant: 1, date: 1, status: 1 });

module.exports = mongoose.model("Reservation", reservationSchema);
module.exports.RESERVATION_STATUSES = RESERVATION_STATUSES;
module.exports.ACTIVE_RESERVATION_STATUSES = ACTIVE_RESERVATION_STATUSES;
module.exports.MODIFIABLE_STATUSES = MODIFIABLE_STATUSES;
module.exports.OWNER_ALLOWED_STATUSES = OWNER_ALLOWED_STATUSES;

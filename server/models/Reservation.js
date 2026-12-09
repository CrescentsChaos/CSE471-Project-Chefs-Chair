const mongoose = require("mongoose");
const { SEATING_AREAS, TIME_REGEX } = require("./VenueConfig");

const RESERVATION_STATUSES = [
  "Pending",
  "Confirmed",
  "Declined",
  "Cancelled",
  "CheckedIn",
  "Completed",
  "NoShow",
];

const ACTIVE_RESERVATION_STATUSES = ["Pending", "Confirmed", "CheckedIn"];
const MODIFIABLE_STATUSES = ["Pending", "Confirmed"];
const OWNER_ALLOWED_STATUSES = ["Confirmed", "Declined", "CheckedIn", "Completed", "NoShow"];

const reservationSchema = new mongoose.Schema(
  {
    venueName: {
      type: String,
      default: "Chef's Chair",
      trim: true,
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
    customerEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    customerPhone: {
      type: String,
      trim: true,
      default: "",
    },
    date: {
      type: String,
      required: [true, "Reservation date is required"],
      index: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"],
    },
    timeSlot: {
      type: String,
      required: [true, "Time slot is required"],
      match: [TIME_REGEX, "Time slot must be in HH:mm format"],
    },
    endTime: {
      type: String,
      required: [true, "End time is required"],
      match: [TIME_REGEX, "End time must be in HH:mm format"],
    },
    partySize: {
      type: Number,
      required: [true, "Party size is required"],
      min: [1, "Party size must be at least 1"],
    },
    seatingArea: {
      type: String,
      enum: SEATING_AREAS,
      required: [true, "Seating area is required"],
    },
    tableNumber: {
      type: String,
      required: [true, "Table number is required"],
      trim: true,
    },
    tableId: {
      type: mongoose.Schema.Types.ObjectId,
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

reservationSchema.index({ date: 1, tableNumber: 1, status: 1 });
reservationSchema.index({ date: 1, timeSlot: 1, status: 1 });

module.exports = mongoose.model("Reservation", reservationSchema);
module.exports.RESERVATION_STATUSES = RESERVATION_STATUSES;
module.exports.ACTIVE_RESERVATION_STATUSES = ACTIVE_RESERVATION_STATUSES;
module.exports.MODIFIABLE_STATUSES = MODIFIABLE_STATUSES;
module.exports.OWNER_ALLOWED_STATUSES = OWNER_ALLOWED_STATUSES;

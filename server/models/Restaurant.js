const mongoose = require("mongoose");

const SEATING_AREAS = ["indoor", "outdoor", "rooftop", "window"];
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const tableSchema = new mongoose.Schema({
  label: { type: String, required: [true, "Table label is required"], trim: true },
  seatingArea: {
    type: String,
    enum: SEATING_AREAS,
    required: [true, "Seating area is required"],
  },
  capacity: { type: Number, required: [true, "Table capacity is required"], min: [1, "Capacity must be at least 1"] },
  isActive: { type: Boolean, default: true },
});

const restaurantSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true },
    location: { type: String, required: [true, "Location is required"], trim: true },
    isCentral: { type: Boolean, default: false }, // true = Chef's Table, the only restaurant with seats
    logo: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
    cuisineType: { type: String, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      match: [/^$|^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    website: { type: String, trim: true, default: "" },
    openingHours: {
      open: {
        type: String,
        default: "10:00",
        match: [TIME_REGEX, "Opening time must be in HH:mm format"],
      },
      close: {
        type: String,
        default: "22:00",
        match: [TIME_REGEX, "Closing time must be in HH:mm format"],
      },
    },
    slotDurationMinutes: {
      type: Number,
      default: 90,
      min: [30, "Slot duration must be at least 30 minutes"],
    },
    tables: {
      type: [tableSchema],
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Restaurant", restaurantSchema);
module.exports.SEATING_AREAS = SEATING_AREAS;

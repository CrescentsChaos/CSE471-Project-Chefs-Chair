const mongoose = require("mongoose");

const SEATING_AREAS = ["indoor", "outdoor", "rooftop", "window"];
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const venueTableSchema = new mongoose.Schema({
  tableNumber: {
    type: String,
    required: [true, "Table number is required"],
    trim: true,
  },
  capacity: {
    type: Number,
    required: [true, "Table capacity is required"],
    min: [1, "Capacity must be at least 1"],
  },
  seatingArea: {
    type: String,
    enum: SEATING_AREAS,
    required: [true, "Seating area is required"],
  },
  isActive: {
    type: Boolean,
    default: true,
  },
});

const venueConfigSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      default: "chefs-chair",
      unique: true,
      immutable: true,
    },
    venueName: {
      type: String,
      default: "Chef's Chair",
      trim: true,
    },
    openingHours: {
      openTime: {
        type: String,
        default: "10:00",
        match: [TIME_REGEX, "Opening time must be in HH:mm format"],
      },
      closeTime: {
        type: String,
        default: "22:00",
        match: [TIME_REGEX, "Closing time must be in HH:mm format"],
      },
      slotDurationMinutes: {
        type: Number,
        default: 30,
        min: [0, "Buffer interval cannot be negative"],
      },
      reservationDurationMinutes: {
        type: Number,
        default: 90,
        min: [30, "Reservation duration must be at least 30 minutes"],
      },
    },
    tables: {
      type: [venueTableSchema],
      default: [],
    },
  },
  { timestamps: true }
);

// Atomically fetch or initialize the single global Chef's Chair configuration
venueConfigSchema.statics.getSingleton = async function getSingleton() {
  let config = await this.findOne({ singletonKey: "chefs-chair" });
  if (!config) {
    config = await this.findOneAndUpdate(
      { singletonKey: "chefs-chair" },
      { $setOnInsert: { singletonKey: "chefs-chair", venueName: "Chef's Chair" } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
  }
  return config;
};

module.exports = mongoose.model("VenueConfig", venueConfigSchema);
module.exports.SEATING_AREAS = SEATING_AREAS;
module.exports.TIME_REGEX = TIME_REGEX;

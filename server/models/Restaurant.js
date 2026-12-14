const mongoose = require("mongoose");

const restaurantSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true },
    location: { type: String, required: [true, "Location is required"], trim: true },
    isCentral: { type: Boolean, default: false }, // true = Chef's Table, the only restaurant with seats
    logo: { type: String, trim: true, default: "" },
    description: { type: String, trim: true, default: "" },
    cuisineType: { type: String, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    ownerEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      match: [/^$|^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      match: [/^$|^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    website: { type: String, trim: true, default: "" },
    deliveryHours: {
      openTime: { type: String, default: "10:00", match: [/^([01]\d|2[0-3]):[0-5]\d$/, "Delivery openTime must be HH:mm"] },
      closeTime: { type: String, default: "22:00", match: [/^([01]\d|2[0-3]):[0-5]\d$/, "Delivery closeTime must be HH:mm"] },
    },
    prepTimeMinutes: { type: Number, default: 30, min: 0 },
    slotDurationMinutes: { type: Number, default: 30, min: 15 },
    maxOrdersPerSlot: { type: Number, default: 5, min: 1 },
    cutoffMinutesBeforeSlot: { type: Number, default: 60, min: 0 },
    // Delivery area (Delivery Address & Coordinates feature)
    latitude: { type: Number, default: null, min: [-90, "Latitude must be between -90 and 90"], max: [90, "Latitude must be between -90 and 90"] },
    longitude: { type: Number, default: null, min: [-180, "Longitude must be between -180 and 180"], max: [180, "Longitude must be between -180 and 180"] },
    deliveryRadiusKm: { type: Number, default: 10, min: [0.1, "Delivery radius must be at least 0.1 km"] },
    deliveryBaseFee: { type: Number, default: 30, min: [0, "Delivery base fee cannot be negative"] },
    deliveryFeePerKm: { type: Number, default: 10, min: [0, "Delivery fee per km cannot be negative"] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Restaurant", restaurantSchema);

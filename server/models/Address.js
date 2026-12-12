const mongoose = require("mongoose");

// A saved delivery address of a customer. Latitude / longitude come from the geocoding API
// (a picked auto-complete suggestion or a dropped map pin) and are used for the delivery radius and fee.
const addressSchema = new mongoose.Schema(
  {
    customerId: { type: String, required: true, index: true },
    label: { type: String, trim: true, maxlength: [40, "Label can be at most 40 characters"], default: "" }, // Home, Work...
    address: {
      type: String,
      required: [true, "Address is required"],
      trim: true,
      maxlength: [300, "Address can be at most 300 characters"],
    },
    latitude: {
      type: Number,
      required: [true, "Address needs a map location"],
      min: [-90, "Invalid latitude"],
      max: [90, "Invalid latitude"],
    },
    longitude: {
      type: Number,
      required: [true, "Address needs a map location"],
      min: [-180, "Invalid longitude"],
      max: [180, "Invalid longitude"],
    },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Address", addressSchema);

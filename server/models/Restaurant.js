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
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      match: [/^$|^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    website: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Restaurant", restaurantSchema);

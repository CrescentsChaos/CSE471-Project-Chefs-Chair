const mongoose = require("mongoose");

// WEATHER FEATURE - one document for EVERY weather lookup (search log).
// Collection in MongoDB Compass: chefs-chair -> weatherlogs
const weatherLogSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    kind: { type: String, enum: ["forecast", "outlook", "owner"], required: true }, // which screen asked
    requestedBy: { type: String, default: "" }, // x-user-id (or "guest")
    role: { type: String, default: "" },
    date: String, // date the person looked up (forecast lookups)
    time: String, // time the person looked up (forecast lookups)
    source: { type: String, enum: ["openweather", "database", "database-backup"], required: true },
    city: String,
    available: { type: Boolean, default: true }, // false = date outside the 5-day range
    resultCount: Number, // outlook / owner lookups: how many slots or bookings were returned
    result: {
      // forecast lookups: what the customer was shown
      temp: Number,
      rainChance: Number,
      windKmh: Number,
      description: String,
      risk: String,
      warnings: [String],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("WeatherLog", weatherLogSchema);

const mongoose = require("mongoose");

// WEATHER FEATURE - one saved 3-hour forecast slot per restaurant + date + time.
// Collection in MongoDB Compass: chefs-chair -> weatherforecasts
// Filled every time the OpenWeather API is called; also used to answer repeat lookups
// (and as a backup when the API is unreachable).
const weatherForecastSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    city: { type: String, default: "" },
    lat: Number, // coordinates this forecast was fetched for
    lon: Number, // (saved rows are only reused while these match the current location)
    date: { type: String, required: true }, // local YYYY-MM-DD
    time: { type: String, required: true }, // local HH:mm
    localMs: { type: Number, required: true }, // local clock time as a number (used to find the closest slot)
    temp: Number,
    feelsLike: Number,
    humidity: Number,
    rainChance: Number, // %
    windKmh: Number,
    description: String,
    weatherId: Number, // OpenWeather condition id
    isNight: Boolean,
    risk: { type: String, enum: ["good", "caution", "bad"] },
    warnings: [String],
    fetchedAt: { type: Date, default: Date.now }, // when we last got it from OpenWeather
  },
  { timestamps: true }
);

weatherForecastSchema.index({ restaurant: 1, date: 1, time: 1 }, { unique: true });

module.exports = mongoose.model("WeatherForecast", weatherForecastSchema);

const mongoose = require("mongoose");

// Stores Google OAuth2 tokens per user so confirmed scheduled deliveries can auto-sync to Google Calendar.
const calendarConnectionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true, index: true },
    email: { type: String, trim: true, lowercase: true, default: "" },
    accessToken: { type: String, default: "" },
    refreshToken: { type: String, default: "" },
    scope: { type: String, default: "" },
    tokenType: { type: String, default: "Bearer" },
    expiryDate: { type: Number, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CalendarConnection", calendarConnectionSchema);

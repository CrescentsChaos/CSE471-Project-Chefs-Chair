const mongoose = require("mongoose");
const { SEATING_AREAS } = require("./VenueConfig");

// Waiting  -> in the queue
// Offered  -> a table is held for the customer until offerExpiresAt
// Confirmed-> customer took the table (a Reservation was created)
// Expired  -> offer timed out (or the slot started) / Left -> customer left the queue
const WAITLIST_STATUSES = ["Waiting", "Offered", "Confirmed", "Expired", "Left"];
const ACTIVE_WAITLIST_STATUSES = ["Waiting", "Offered"];

const waitlistSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, trim: true, lowercase: true },
    customerPhone: { type: String, trim: true, default: "" },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    partySize: { type: Number, required: true, min: 1 },
    seatingPreference: { type: String, enum: [...SEATING_AREAS, "any"], default: "any" },
    specialRequests: { type: String, trim: true, maxlength: 300, default: "" },
    status: { type: String, enum: WAITLIST_STATUSES, default: "Waiting" },
    offeredTableId: { type: mongoose.Schema.Types.ObjectId, default: null },
    offeredTableLabel: { type: String, default: "" },
    offerExpiresAt: { type: Date, default: null },
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", default: null },
  },
  { timestamps: true }
);

waitlistSchema.index({ restaurant: 1, date: 1, startTime: 1, status: 1 });
waitlistSchema.index({ status: 1, offerExpiresAt: 1 });

module.exports = mongoose.model("Waitlist", waitlistSchema);
module.exports.WAITLIST_STATUSES = WAITLIST_STATUSES;
module.exports.ACTIVE_WAITLIST_STATUSES = ACTIVE_WAITLIST_STATUSES;

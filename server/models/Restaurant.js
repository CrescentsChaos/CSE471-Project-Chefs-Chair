
const mongoose = require('mongoose');

const restaurantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    cuisine: String,
    owner: { type: mongoose.Schema.Types.ObjectId, required: true }, // ref: 'User' later
    isApproved: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Restaurant || mongoose.model('Restaurant', restaurantSchema);

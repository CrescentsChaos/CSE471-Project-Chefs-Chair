const mongoose = require("mongoose");

// Uploaded pictures live in MongoDB so they survive on serverless hosts (Vercel has no persistent disk)
const storedImageSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true },
    contentType: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.StoredImage || mongoose.model("StoredImage", storedImageSchema);

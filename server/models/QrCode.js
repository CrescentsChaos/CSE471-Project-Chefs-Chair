const mongoose = require("mongoose");

// One QR code per reservation or order. `used` flips to true exactly once (see qrController.verify).
const qrCodeSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["reservation", "order"], required: true },
    refId: { type: mongoose.Schema.Types.ObjectId, required: true },
    reference: { type: String, required: true, unique: true }, // e.g. RSV-1A2B3C4D
    token: { type: String, required: true }, // secret half of the code
    image: { type: String, default: "" }, // PNG data URL returned by the QR API ("" if the API was down)
    used: { type: Boolean, default: false },
    usedAt: { type: Date, default: null },
    usedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

qrCodeSchema.index({ kind: 1, refId: 1 }, { unique: true });

module.exports = mongoose.model("QrCode", qrCodeSchema);

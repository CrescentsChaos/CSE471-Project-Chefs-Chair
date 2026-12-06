const mongoose = require("mongoose");

// One document for the whole site. An empty string means "use the default picture".
const brandingSchema = new mongoose.Schema({
  key: { type: String, default: "site", unique: true },
  logo: { type: String, default: "" },
  hero: { type: String, default: "" },
});

module.exports = mongoose.model("Branding", brandingSchema);

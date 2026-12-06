const Branding = require("../models/Branding");
const { asyncHandler, httpError, deleteImageFile } = require("../utils/helpers");

const SLOTS = ["logo", "hero"];
const getSettings = async () =>
  (await Branding.findOne({ key: "site" })) || (await Branding.create({ key: "site" }));

function checkSlot(slot) {
  if (!SLOTS.includes(slot)) throw httpError(404, "Unknown picture");
}

// GET /api/branding   (public) -> { logo, hero }  (empty = default picture)
exports.getBranding = asyncHandler(async (req, res) => {
  const { logo, hero } = await getSettings();
  res.json({ logo, hero });
});

// PUT /api/branding/:slot   (owner/admin, multipart "image")  slot = logo | hero
exports.setPicture = asyncHandler(async (req, res) => {
  const { slot } = req.params;
  try {
    checkSlot(slot);
    if (!req.file) throw httpError(400, "Choose an image file");
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
    throw err;
  }
  const settings = await getSettings();
  deleteImageFile(settings[slot]);
  settings[slot] = `/uploads/${req.file.filename}`;
  await settings.save();
  res.json({ logo: settings.logo, hero: settings.hero });
});

// DELETE /api/branding/:slot   (owner/admin) -> back to the default picture
exports.resetPicture = asyncHandler(async (req, res) => {
  const { slot } = req.params;
  checkSlot(slot);
  const settings = await getSettings();
  deleteImageFile(settings[slot]);
  settings[slot] = "";
  await settings.save();
  res.json({ logo: settings.logo, hero: settings.hero });
});

const express = require("express");
const Restaurant = require("../models/Restaurant");
const { asyncHandler, httpError, assertRestaurantOwner } = require("../utils/helpers");
const { protect, requireRole } = require("../middleware/auth");
const geocoding = require("../services/geocoding");
const { validCoords } = require("../utils/geo");

const router = express.Router();

// Delivery area fields come from a form as text: "" -> null for the coordinates, numbers for the rest.
// Only fields that were actually sent are touched.
function cleanDeliveryFields(payload) {
  for (const key of ["latitude", "longitude"]) {
    if (!(key in payload)) continue;
    payload[key] = payload[key] === "" || payload[key] === null ? null : Number(payload[key]);
  }
  for (const key of ["deliveryRadiusKm", "deliveryBaseFee", "deliveryFeePerKm"]) {
    if (!(key in payload)) continue;
    if (payload[key] === "" || payload[key] === null) delete payload[key]; // keep the default / current value
    else payload[key] = Number(payload[key]);
  }
  // both coordinates or none
  const hasLat = payload.latitude !== undefined && payload.latitude !== null;
  const hasLng = payload.longitude !== undefined && payload.longitude !== null;
  if (hasLat !== hasLng) throw httpError(400, "Enter both latitude and longitude (or leave both empty)");
  if (hasLat && !validCoords(payload.latitude, payload.longitude)) {
    throw httpError(400, "Latitude must be between -90 and 90 and longitude between -180 and 180");
  }
}

// Best effort: find the map position of the restaurant's address (never blocks saving)
async function geocodeLocation(location) {
  const found = await geocoding.search(location, 1).catch(() => []);
  return found[0] || null;
}

// List all
router.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await Restaurant.find().sort({ isCentral: -1, createdAt: -1 }));
  })
);

// Create (owner or admin). An owner automatically becomes the owner of what they create.
router.post(
  "/",
  protect,
  requireRole("owner", "admin"),
  asyncHandler(async (req, res) => {
    const payload = { ...req.body };
    delete payload.isCentral; // Central venue record is managed by the server
    delete payload.owner;
    delete payload.ownerEmail;
    cleanDeliveryFields(payload);
    if (req.user.role === "owner") {
      if (/^[0-9a-fA-F]{24}$/.test(String(req.user.id))) payload.owner = req.user.id;
      if (req.user.email) {
        payload.ownerEmail = req.user.email.toLowerCase();
        if (!payload.email) payload.email = req.user.email.toLowerCase();
      }
    }
    if ((payload.latitude === undefined || payload.latitude === null) && payload.location) {
      const found = await geocodeLocation(payload.location);
      if (found) Object.assign(payload, { latitude: found.latitude, longitude: found.longitude });
    }
    res.status(201).json(await Restaurant.create(payload));
  })
);

// Update
router.put(
  "/:id",
  protect,
  requireRole("owner", "admin"),
  asyncHandler(async (req, res) => {
    const payload = { ...req.body };
    delete payload.isCentral;
    delete payload.owner; // ownership can't be changed from the edit form
    delete payload.ownerEmail;
    // admin: any restaurant incl. Chef's Table; owner: only their own restaurant
    const existing = await assertRestaurantOwner(req.params.id, req.user);
    cleanDeliveryFields(payload);
    if (!existing.isCentral) {
      const newLat = payload.latitude !== undefined ? payload.latitude : existing.latitude;
      const newLng = payload.longitude !== undefined ? payload.longitude : existing.longitude;
      const location = payload.location !== undefined ? String(payload.location).trim() : existing.location;
      // no coordinates yet, or the address text changed while the owner kept the old coordinates: look the address up
      const locationChanged = location !== existing.location;
      const coordsUntouched = newLat === existing.latitude && newLng === existing.longitude;
      if (location && (newLat === null || newLat === undefined || (locationChanged && coordsUntouched))) {
        const found = await geocodeLocation(location);
        if (found) Object.assign(payload, { latitude: found.latitude, longitude: found.longitude });
      }
    }
    const updated = await Restaurant.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    if (!updated) throw httpError(404, "Restaurant not found");
    res.json(updated);
  })
);

// Delete
router.delete(
  "/:id",
  protect,
  requireRole("owner", "admin"),
  asyncHandler(async (req, res) => {
    const existing = await assertRestaurantOwner(req.params.id, req.user);
    if (existing.isCentral) {
      throw httpError(400, "Chef's Table is the central restaurant and cannot be deleted");
    }
    await existing.deleteOne();
    res.json({ message: "Restaurant deleted" });
  })
);

module.exports = router;

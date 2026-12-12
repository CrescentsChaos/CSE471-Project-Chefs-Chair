const express = require("express");
const geocoding = require("../services/geocoding");
const { asyncHandler, httpError } = require("../utils/helpers");
const { validCoords } = require("../utils/geo");

const router = express.Router();

// GET /api/geo/search?q=...   -> auto-complete suggestions [{ label, latitude, longitude }]
router.get(
  "/search",
  asyncHandler(async (req, res) => {
    res.json(await geocoding.search(req.query.q));
  })
);

// GET /api/geo/reverse?lat=..&lng=..   -> { label, latitude, longitude } for a dropped pin
router.get(
  "/reverse",
  asyncHandler(async (req, res) => {
    if (!validCoords(req.query.lat, req.query.lng)) throw httpError(400, "lat and lng must be valid coordinates");
    res.json(await geocoding.reverse(Number(req.query.lat), Number(req.query.lng)));
  })
);

module.exports = router;

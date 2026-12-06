const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const weather = require("../controllers/weatherController");

const router = express.Router();

// Public (booking page + weather page)
router.get("/forecast", weather.getForecast);
router.get("/outlook", weather.getOutlook);

// Owner / Admin (reservation dashboard)
router.get("/owner/:restaurantId", protect, requireRole("owner", "admin"), weather.getOwnerWeather);
router.get("/logs/:restaurantId", protect, requireRole("owner", "admin"), weather.getLogs);

module.exports = router;

const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const reservation = require("../controllers/reservationController");

const router = express.Router();
const ownerOnly = [protect, requireRole("owner", "admin")];

// ---- Public ----
router.get("/availability", reservation.getAvailability);

// ---- Customer ----
router.get("/my", protect, reservation.getMyReservations);
router.post("/", protect, reservation.createReservation);
router.patch("/:id", protect, reservation.updateReservation);
router.patch("/:id/cancel", protect, reservation.cancelReservation);

// ---- Owner / Admin ----
router.get("/restaurant/:restaurantId", ...ownerOnly, reservation.getRestaurantReservations);
router.patch("/:id/status", ...ownerOnly, reservation.updateReservationStatus);

module.exports = router;

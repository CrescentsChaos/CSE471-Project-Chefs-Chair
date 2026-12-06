const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const reservation = require("../controllers/reservationController");

const router = express.Router();
const ownerOnly = [protect, requireRole("owner", "admin")];

// ---- Global Chef's Chair Venue Config ----
router.get("/venue", reservation.getVenueConfig);
router.put("/venue", ...ownerOnly, reservation.updateVenueConfig);

// ---- Public Availability ----
router.get("/availability", reservation.getAvailability);

// ---- Reservations (Customer + Owner) ----
router.get("/", protect, reservation.listReservations);
router.get("/my", protect, reservation.listReservations);
router.post("/", protect, reservation.createReservation);
router.patch("/:id", protect, reservation.updateReservation);
router.patch("/:id/cancel", protect, reservation.cancelReservation);

// ---- Owner / Admin Status Transitions ----
router.patch("/:id/status", ...ownerOnly, reservation.updateReservationStatus);

module.exports = router;

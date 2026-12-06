const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const waitlist = require("../controllers/waitlistController");

const router = express.Router();

// ---- Customer ----
router.post("/", protect, waitlist.joinWaitlist);
router.get("/my", protect, waitlist.getMyWaitlist);
router.post("/:id/confirm", protect, waitlist.confirmOffer);
router.patch("/:id/leave", protect, waitlist.leaveWaitlist);

// ---- Owner / Admin ----
router.get("/restaurant/:restaurantId", protect, requireRole("owner", "admin"), waitlist.getRestaurantWaitlist);

module.exports = router;

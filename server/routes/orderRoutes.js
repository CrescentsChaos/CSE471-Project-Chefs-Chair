const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const order = require("../controllers/orderController");

const router = express.Router();
const ownerOnly = [protect, requireRole("owner", "admin")];

// ---- Customer ----
router.post("/", protect, order.createOrder);
router.get("/my", protect, order.getMyOrders);
router.patch("/:id/cancel", protect, order.cancelOrder);

// ---- Owner / Admin ----
router.get("/restaurant/:restaurantId", ...ownerOnly, order.getRestaurantOrders);
router.patch("/:id/status", ...ownerOnly, order.updateOrderStatus);

module.exports = router;

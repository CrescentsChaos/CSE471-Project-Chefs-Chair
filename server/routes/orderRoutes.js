const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const order = require("../controllers/orderController");

const router = express.Router();
const ownerOnly = [protect, requireRole("owner", "admin")];

// ---- Public Delivery Slots ----
router.get("/delivery-slots", order.getDeliverySlots);

// ---- Customer ----
router.post("/", protect, order.createOrder);
router.post("/recurring", protect, order.createRecurringOrder);
router.get("/my", protect, order.getMyOrders);
router.get("/recurring/my", protect, order.getMyRecurringPlans);
router.get("/:id/receipt", protect, order.downloadReceipt);
router.patch("/:id/reschedule", protect, order.rescheduleOrder);
router.patch("/:id/cancel", protect, order.cancelOrder);
router.patch("/recurring/:planId/cancel", protect, order.cancelRecurringPlan);
router.patch("/:id", protect, order.updateOrder);
router.put("/:id", protect, order.updateOrder);

// ---- Owner / Admin ----
router.get("/restaurant/:restaurantId", ...ownerOnly, order.getRestaurantOrders);
router.get("/restaurant/:restaurantId/schedule-queue", ...ownerOnly, order.getRestaurantScheduleQueue);
router.put("/restaurant/:restaurantId/delivery-settings", ...ownerOnly, order.updateDeliverySettings);
router.patch("/recurring/:planId/status", ...ownerOnly, order.updateRecurringPlanStatus);
router.patch("/:id/status", ...ownerOnly, order.updateOrderStatus);

module.exports = router;

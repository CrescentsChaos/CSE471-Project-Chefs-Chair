const express = require("express");
const { protect } = require("../middleware/auth");
const notifications = require("../controllers/notificationController");

const router = express.Router();

router.get("/", protect, notifications.getMyNotifications);
router.patch("/read-all", protect, notifications.markAllRead); // must stay above "/:id/read"
router.patch("/:id/read", protect, notifications.markRead);

module.exports = router;

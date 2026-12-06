const Notification = require("../models/Notification");
const { asyncHandler, httpError } = require("../utils/helpers");

// GET /api/notifications   (latest 30 + how many are unread)
exports.getMyNotifications = asyncHandler(async (req, res) => {
  const userId = String(req.user.id);
  const [items, unreadCount] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ userId, read: false }),
  ]);
  res.json({ items, unreadCount });
});

// PATCH /api/notifications/:id/read
exports.markRead = asyncHandler(async (req, res) => {
  const updated = await Notification.findOneAndUpdate(
    { _id: req.params.id, userId: String(req.user.id) },
    { read: true },
    { new: true }
  );
  if (!updated) throw httpError(404, "Notification not found");
  res.json(updated);
});

// PATCH /api/notifications/read-all
exports.markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ userId: String(req.user.id), read: false }, { read: true });
  res.json({ ok: true });
});

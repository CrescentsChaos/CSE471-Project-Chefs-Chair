const Notification = require("../models/Notification");

// Create an in-app notification for one user
function createNotification(userId, { type, title, message = "", data = {} }) {
  return Notification.create({ userId: String(userId), type, title, message, data });
}

module.exports = { createNotification };

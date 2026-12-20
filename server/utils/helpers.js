const fs = require('fs');
const path = require('path');
const Restaurant = require('../models/Restaurant');
const StoredImage = require('../models/StoredImage');

// Wrap async controllers so errors go to the error handler
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Create an error with an HTTP status
const httpError = (status, message) => Object.assign(new Error(message), { status });

// Make sure the logged-in user owns this restaurant (or is admin)
async function assertRestaurantOwner(restaurantId, user) {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw httpError(404, 'Restaurant not found');
  if (restaurant.owner && user.role !== 'admin' && String(restaurant.owner) !== String(user.id)) {
    throw httpError(403, 'This is not your restaurant');
  }
  return restaurant;
}

// Delete an uploaded image: a DB-stored one ("/api/images/<id>") or an old file on disk (ignores errors)
function deleteImageFile(imagePath) {
  if (!imagePath) return;
  const m = /^\/api\/images\/([a-f0-9]{24})$/i.exec(imagePath);
  if (m) {
    StoredImage.findByIdAndDelete(m[1]).catch(() => {});
    return;
  }
  const full = path.join(__dirname, '..', imagePath.replace(/^\//, ''));
  fs.unlink(full, () => {});
}

// Tags may come as JSON string '["vegan"]', comma string 'vegan,halal', or array
function parseTags(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch (e) {}
  return String(value).split(',').map((t) => t.trim()).filter(Boolean);
}

// Validate an email address; returns it trimmed and lowercased
const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
function assertEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) throw httpError(400, 'A valid email address is required');
  return email;
}

// Only the central restaurant (Chef's Table) has seats
function assertCentral(restaurant) {
  if (!restaurant.isCentral) throw httpError(400, "Seats can only be booked at Chef's Table");
}

module.exports = { asyncHandler, httpError, assertRestaurantOwner, deleteImageFile, parseTags, assertEmail, assertCentral };

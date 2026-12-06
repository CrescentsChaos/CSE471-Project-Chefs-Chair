const express = require("express");
const Restaurant = require("../models/Restaurant");
const { protect, requireRole } = require("../middleware/auth");
const { asyncHandler, httpError, assertRestaurantOwner, assertCentral } = require("../utils/helpers");
const { processAllDates } = require("../services/waitlist");

const router = express.Router();

// Safely parse fields that may arrive as JSON strings (e.g. FormData) or objects/arrays
function parseJsonField(value, fieldName) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw httpError(400, `Invalid JSON format for ${fieldName}`);
  }
}

// Normalize and validate restaurant reservation configuration fields in a request payload
function normalizeRestaurantPayload(body) {
  const payload = { ...body };
  delete payload.isCentral; // Chef's Table is created by the server, nobody can (un)set this flag

  if (payload.openingHours !== undefined) {
    const parsedHours = parseJsonField(payload.openingHours, "openingHours");
    if (parsedHours !== undefined) {
      if (typeof parsedHours !== "object" || parsedHours === null || Array.isArray(parsedHours)) {
        throw httpError(400, "openingHours must be an object with open and close times");
      }
      payload.openingHours = parsedHours;
    } else {
      delete payload.openingHours;
    }
  }

  if (payload.slotDurationMinutes !== undefined && payload.slotDurationMinutes !== "") {
    const duration = Number(payload.slotDurationMinutes);
    if (!Number.isFinite(duration)) {
      throw httpError(400, "slotDurationMinutes must be a valid number");
    }
    payload.slotDurationMinutes = duration;
  } else if (payload.slotDurationMinutes === "") {
    delete payload.slotDurationMinutes;
  }

  if (payload.tables !== undefined) {
    const parsedTables = parseJsonField(payload.tables, "tables");
    if (parsedTables !== undefined) {
      if (!Array.isArray(parsedTables)) {
        throw httpError(400, "tables must be an array");
      }
      payload.tables = parsedTables;
    } else {
      delete payload.tables;
    }
  }

  return payload;
}

// Validate that openingHours.open and close are valid HH:mm and open < close
function assertValidOpeningHours(openingHours) {
  if (!openingHours) return;
  const open = openingHours.open || "10:00";
  const close = openingHours.close || "22:00";
  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timeRegex.test(open) || !timeRegex.test(close)) {
    throw httpError(400, "Opening and closing times must be in 24-hour HH:mm format");
  }
  if (open >= close) {
    throw httpError(400, "Opening time must be earlier than closing time");
  }
}

// List all
router.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await Restaurant.find().sort({ isCentral: -1, createdAt: -1 }));
  })
);

// Create
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const payload = normalizeRestaurantPayload(req.body);
    delete payload.tables; // only Chef's Table has seats
    assertValidOpeningHours(payload.openingHours);
    const created = await Restaurant.create(payload);
    res.status(201).json(created);
  })
);

// Update
router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) throw httpError(404, "Restaurant not found");

    const payload = normalizeRestaurantPayload(req.body);
    delete payload.tables; // seats are managed through PUT /:id/tables (Chef's Table only)
    if (payload.openingHours) {
      const mergedHours = {
        open: payload.openingHours.open ?? restaurant.openingHours?.open ?? "10:00",
        close: payload.openingHours.close ?? restaurant.openingHours?.close ?? "22:00",
      };
      assertValidOpeningHours(mergedHours);
      payload.openingHours = mergedHours;
    }

    Object.assign(restaurant, payload);
    await restaurant.save();
    res.json(restaurant);
  })
);

// Owner: manage restaurant tables, opening hours, and slot duration
router.put(
  "/:id/tables",
  protect,
  requireRole("owner", "admin"),
  asyncHandler(async (req, res) => {
    const restaurant = await assertRestaurantOwner(req.params.id, req.user);
    assertCentral(restaurant);
    const payload = normalizeRestaurantPayload(req.body);

    if (payload.openingHours !== undefined) {
      const mergedHours = {
        open: payload.openingHours.open ?? restaurant.openingHours?.open ?? "10:00",
        close: payload.openingHours.close ?? restaurant.openingHours?.close ?? "22:00",
      };
      assertValidOpeningHours(mergedHours);
      restaurant.openingHours = mergedHours;
    }

    if (payload.slotDurationMinutes !== undefined) {
      restaurant.slotDurationMinutes = payload.slotDurationMinutes;
    }

    if (payload.tables !== undefined) {
      restaurant.tables = payload.tables;
    }

    await restaurant.save();
    await processAllDates(restaurant._id); // new/changed tables may help people on the waitlist
    res.json(restaurant);
  })
);

// Delete
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await Restaurant.findById(req.params.id);
    if (!existing) throw httpError(404, "Restaurant not found");
    if (existing.isCentral) throw httpError(400, "Chef's Table is the central restaurant and cannot be deleted");
    await existing.deleteOne();
    res.json({ message: "Restaurant deleted" });
  })
);

module.exports = router;

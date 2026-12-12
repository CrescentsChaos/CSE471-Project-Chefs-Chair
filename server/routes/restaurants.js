const express = require("express");
const Restaurant = require("../models/Restaurant");
const { asyncHandler, httpError } = require("../utils/helpers");

const router = express.Router();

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
    const payload = { ...req.body };
    delete payload.isCentral; // Central venue record is managed by the server
    res.status(201).json(await Restaurant.create(payload));
  })
);

// Update
router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const payload = { ...req.body };
    delete payload.isCentral;
    const updated = await Restaurant.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    if (!updated) throw httpError(404, "Restaurant not found");
    res.json(updated);
  })
);

// Delete
router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const existing = await Restaurant.findById(req.params.id);
    if (!existing) throw httpError(404, "Restaurant not found");
    if (existing.isCentral) {
      throw httpError(400, "Chef's Table is the central restaurant and cannot be deleted");
    }
    await existing.deleteOne();
    res.json({ message: "Restaurant deleted" });
  })
);

module.exports = router;

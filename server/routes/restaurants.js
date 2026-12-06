const express = require("express");
const Restaurant = require("../models/Restaurant");
const { asyncHandler, httpError } = require("../utils/helpers");

const router = express.Router();

// List all
router.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await Restaurant.find().sort({ createdAt: -1 }));
  })
);

// Create
router.post(
  "/",
  asyncHandler(async (req, res) => {
    res.status(201).json(await Restaurant.create(req.body));
  })
);

// Update
router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const updated = await Restaurant.findByIdAndUpdate(req.params.id, req.body, {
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
    const removed = await Restaurant.findByIdAndDelete(req.params.id);
    if (!removed) throw httpError(404, "Restaurant not found");
    res.json({ message: "Restaurant deleted" });
  })
);

module.exports = router;

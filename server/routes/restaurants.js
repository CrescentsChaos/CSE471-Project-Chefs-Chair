const express = require("express");
const Restaurant = require("../models/Restaurant");

const router = express.Router();

// List all
router.get("/", async (req, res, next) => {
  try {
    res.json(await Restaurant.find().sort({ createdAt: -1 }));
  } catch (err) {
    next(err);
  }
});

// Create
router.post("/", async (req, res, next) => {
  try {
    res.status(201).json(await Restaurant.create(req.body));
  } catch (err) {
    next(err);
  }
});

// Update
router.put("/:id", async (req, res, next) => {
  try {
    const updated = await Restaurant.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!updated) return res.status(404).json({ message: "Restaurant not found" });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Delete
router.delete("/:id", async (req, res, next) => {
  try {
    const removed = await Restaurant.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ message: "Restaurant not found" });
    res.json({ message: "Restaurant deleted" });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

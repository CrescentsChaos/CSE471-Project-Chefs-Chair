const express = require("express");
const { protect } = require("../middleware/auth");
const hype = require("../controllers/hypeController");

const router = express.Router();

router.get("/", hype.getHypeBoard);
router.post("/reviews", protect, hype.addDishReview);
router.get("/favorites", protect, hype.getMyFavorites);
router.post("/favorites/toggle", protect, hype.toggleFavorite);

module.exports = router;

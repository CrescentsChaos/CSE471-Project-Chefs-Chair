const express = require("express");
const { protect } = require("../middleware/auth");
const address = require("../controllers/addressController");

const router = express.Router();

// Customer's saved delivery addresses
router.get("/", protect, address.listMine);
router.post("/", protect, address.create);
router.get("/quote", protect, address.quote); // must stay above "/:id"
router.put("/:id", protect, address.update);
router.patch("/:id/default", protect, address.setDefault);
router.delete("/:id", protect, address.remove);

module.exports = router;

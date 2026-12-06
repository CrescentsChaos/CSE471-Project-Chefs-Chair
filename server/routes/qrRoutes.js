const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const qr = require("../controllers/qrController");

const router = express.Router();

// Staff scan a customer's code
router.post("/verify", protect, requireRole("owner", "admin"), qr.verify);

module.exports = router;

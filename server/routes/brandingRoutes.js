const express = require("express");
const { protect, requireRole } = require("../middleware/auth");
const upload = require("../middleware/brandingUpload");
const branding = require("../controllers/brandingController");

const router = express.Router();
const ownerOnly = [protect, requireRole("owner", "admin")];

router.get("/", branding.getBranding);
router.put("/:slot", ...ownerOnly, upload, branding.setPicture);
router.delete("/:slot", ...ownerOnly, branding.resetPicture);

module.exports = router;

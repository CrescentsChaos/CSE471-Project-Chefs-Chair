const express = require("express");
const { protect } = require("../middleware/auth");
const { asyncHandler, httpError } = require("../utils/helpers");
const googleCalendarService = require("../services/googleCalendarService");

const router = express.Router();

// GET /api/calendar/status   (check whether customer's Gmail is connected)
router.get(
  "/status",
  protect,
  asyncHandler(async (req, res) => {
    const status = await googleCalendarService.getConnectionStatus(req.user.id);
    res.json(status);
  })
);

// GET /api/calendar/auth-url   (return Google OAuth2 consent URL)
router.get(
  "/auth-url",
  protect,
  asyncHandler(async (req, res) => {
    const result = googleCalendarService.getAuthUrl({
      userId: req.user.id,
      email: req.query.email || "",
    });
    res.json(result);
  })
);

// GET /api/calendar/callback   (OAuth2 redirect handler)
router.get(
  "/callback",
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query;
    const appUrl = process.env.APP_URL || "http://localhost:5173";
    if (error) {
      return res.redirect(`${appUrl}?calendar=denied`);
    }
    if (!code) {
      throw httpError(400, "Authorization code is missing");
    }
    await googleCalendarService.handleOAuthCallback({ code, state });
    res.redirect(`${appUrl}?calendar=connected`);
  })
);

module.exports = router;

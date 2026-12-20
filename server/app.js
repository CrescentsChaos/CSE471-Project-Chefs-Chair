require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const mongoose = require("mongoose");
const { ensureCentralRestaurant, ensureAdmin } = require("./utils/bootstrap");
const { expireStaleOffers } = require("./services/waitlist");
const reservationController = require("./controllers/reservationController");

const app = express();
app.use(cors());
app.use(express.json());

// ---- Database connection (cached so serverless invocations reuse it) ----
const IS_SERVERLESS = Boolean(process.env.VERCEL);
let dbPromise = null;
async function connectDb() {
  if (mongoose.connection.readyState === 1) return;
  if (!dbPromise) {
    const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/chefs-chair";
    dbPromise = mongoose
      .connect(uri, { serverSelectionTimeoutMS: 8000 })
      .then(async () => {
        console.log("MongoDB connected");
        await ensureCentralRestaurant();
        await ensureAdmin().catch((err) => console.error("Admin setup failed:", err.message));
      })
      .catch((err) => {
        dbPromise = null; // allow a retry on the next request
        throw err;
      });
  }
  await dbPromise;
}

// Make sure the DB is ready before any route runs (needed on Vercel, harmless locally)
app.use("/api", async (req, res, next) => {
  try {
    await connectDb();
    if (IS_SERVERLESS) sweepWaitlistThrottled();
    next();
  } catch (err) {
    console.error("MongoDB connection failed:", err.message);
    res.status(503).json({ message: "Database connection failed. Check MONGO_URI on the server." });
  }
});

// No background timers on serverless, so expire stale waitlist offers lazily
let lastSweep = 0;
function sweepWaitlistThrottled() {
  if (Date.now() - lastSweep < 15000) return;
  lastSweep = Date.now();
  expireStaleOffers().catch((err) => console.error("Waitlist sweep failed:", err));
}

// Serve uploaded dish images
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// Dish pictures stored in MongoDB
app.get("/api/images/:id", async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(404).end();
    const img = await require("./models/StoredImage").findById(req.params.id);
    if (!img) return res.status(404).end();
    res.set("Content-Type", img.contentType);
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.send(img.data);
  } catch (err) {
    next(err);
  }
});

app.use("/api/auth", require("./routes/auth"));
app.use("/api/restaurants", require("./routes/restaurants"));
app.get("/api/venue", reservationController.getVenueConfig);
app.use("/api/reservations", require("./routes/reservationRoutes"));
app.use("/api/waitlist", require("./routes/waitlistRoutes"));
app.use("/api/notifications", require("./routes/notificationRoutes"));
app.use("/api/addresses", require("./routes/addressRoutes")); // Delivery Address & Coordinates feature
app.use("/api/geo", require("./routes/geoRoutes")); // free geocoding (OpenStreetMap Nominatim) proxy
app.use("/api/orders", require("./routes/orderRoutes"));
app.use("/api/calendar", require("./routes/calendarRoutes"));
app.use("/api/qr", require("./routes/qrRoutes"));
app.use("/api/weather", require("./routes/weatherRoutes")); // Weather Forecast feature
app.use("/api/hype", require("./routes/hype"));
app.use("/api/rewards", require("./routes/rewardRoutes"));
app.use("/api/reviews", require("./routes/reviewRoutes"));
app.use("/api", require("./routes/menuRoutes"));

// Error handler: turns validation, cast, and HTTP errors into readable messages
app.use((err, req, res, next) => {
  if (err.name === "ValidationError") {
    const message = Object.values(err.errors).map((e) => e.message).join(". ");
    return res.status(400).json({ message });
  }
  if (err.name === "CastError") return res.status(400).json({ message: "Invalid id" });
  if (err.status) return res.status(err.status).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: "Something went wrong on the server" });
});

module.exports = { app, connectDb };

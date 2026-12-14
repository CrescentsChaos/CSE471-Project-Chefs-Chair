require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const mongoose = require("mongoose");
const { ensureCentralRestaurant } = require("./utils/bootstrap");
const { startWaitlistSweeper } = require("./services/waitlist");
const reservationController = require("./controllers/reservationController");

const app = express();
app.use(cors());
app.use(express.json());

// Serve uploaded dish images
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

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

const PORT = process.env.PORT || 1530;
mongoose
  .connect(process.env.MONGO_URI || "mongodb://127.0.0.1:27017/chefs-chair")
  .then(async () => {
    console.log("MongoDB connected");
    await ensureCentralRestaurant();
    startWaitlistSweeper();
    app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("MongoDB connection failed:", err.message);
    process.exit(1);
  });

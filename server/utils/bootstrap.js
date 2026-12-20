const Restaurant = require("../models/Restaurant");
const User = require("../models/User");

// Chef's Table (the central restaurant with all the seats) must always exist.
// Created once with a starter floor plan; the owner can edit the tables in "Reservations & Tables".
async function ensureCentralRestaurant() {
  const existing = await Restaurant.findOne({ isCentral: true });
  if (existing) {
    // replace the wordier text an earlier version created
    if (existing.description && existing.description.startsWith("Reserve your seat here and have food")) {
      existing.description = "Book a seat here.";
      await existing.save();
    }
    // the logo is a PNG now (the old default was an SVG)
    if (existing.logo === "/logo-mark.svg") {
      existing.logo = "/logo-mark.png";
      await existing.save();
    }
    return;
  }
  await Restaurant.create({
    name: "Chef's Table",
    location: "Central dining hall",
    isCentral: true,
    logo: "/logo-mark.png",
    cuisineType: "Dining hub",
    description: "Book a seat here.",
    openingHours: { open: "10:00", close: "22:00" },
    slotDurationMinutes: 90,
    tables: [
      { label: "T1", seatingArea: "indoor", capacity: 2 },
      { label: "T2", seatingArea: "indoor", capacity: 2 },
      { label: "T3", seatingArea: "indoor", capacity: 4 },
      { label: "W1", seatingArea: "window", capacity: 2 },
      { label: "W2", seatingArea: "window", capacity: 4 },
      { label: "R1", seatingArea: "rooftop", capacity: 6 },
    ],
  });
  console.log("Created the central restaurant: Chef's Table");
}

// The admin account (can manage Chef's Table and every restaurant) comes from environment
// variables, never from the sign-up form:  ADMIN_EMAIL, ADMIN_PASSWORD, optional ADMIN_NAME.
// It is created if missing; an existing account with that email is promoted to admin, and its
// password is kept in sync with ADMIN_PASSWORD (change the variable + redeploy to change it).
async function ensureAdmin() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "").trim();
  if (!email || !password) return;

  const existing = await User.findOne({ email }).select("+passwordHash");
  if (!existing) {
    await User.create({
      name: process.env.ADMIN_NAME || "Admin",
      email,
      passwordHash: User.hashPassword(password),
      role: "admin",
    });
    console.log(`Created admin account ${email}`);
    return;
  }

  let changed = false;
  if (existing.role !== "admin") {
    existing.role = "admin";
    existing.restaurantId = null;
    changed = true;
  }
  if (!existing.verifyPassword(password)) {
    existing.passwordHash = User.hashPassword(password);
    changed = true;
  }
  if (changed) {
    await existing.save();
    console.log(`Updated admin account ${email}`);
  }
}

module.exports = { ensureCentralRestaurant, ensureAdmin };

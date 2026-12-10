const Restaurant = require("../models/Restaurant");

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

module.exports = { ensureCentralRestaurant };

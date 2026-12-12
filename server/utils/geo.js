// DELIVERY ADDRESS FEATURE - distance, delivery radius and delivery fee helpers.
const { httpError } = require("./helpers");
const geocoding = require("../services/geocoding");

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

// Is this a usable latitude / longitude pair? (null, "" and non-numbers are rejected)
function validCoords(lat, lng) {
  if (lat === null || lat === undefined || lat === "" || lng === null || lng === undefined || lng === "") {
    return false;
  }
  const la = Number(lat);
  const lo = Number(lng);
  return Number.isFinite(la) && Number.isFinite(lo) && la >= -90 && la <= 90 && lo >= -180 && lo <= 180;
}

// Straight-line (great-circle) distance between two points, in km
function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

const round2 = (n) => Math.round(n * 100) / 100;

// Restaurant (with coordinates) + customer coordinates -> distance, radius check and fee.
//   fee = base fee + fee per km x distance, rounded to a whole amount
function quoteDelivery(restaurant, lat, lng) {
  const radiusKm = restaurant.deliveryRadiusKm ?? 10;
  const baseFee = restaurant.deliveryBaseFee ?? 30;
  const perKm = restaurant.deliveryFeePerKm ?? 10;
  const distanceKm = round2(haversineKm(restaurant.latitude, restaurant.longitude, Number(lat), Number(lng)));
  return {
    distanceKm,
    radiusKm,
    withinRadius: distanceKm <= radiusKm,
    deliveryFee: Math.round(baseFee + perKm * distanceKm),
  };
}

// Make sure the restaurant has coordinates. If it has none yet, its address is geocoded once and saved.
async function ensureRestaurantCoordinates(restaurant) {
  if (validCoords(restaurant.latitude, restaurant.longitude)) return restaurant;
  const found = await geocoding.search(restaurant.location, 1).catch(() => []);
  if (!found[0]) {
    throw httpError(
      400,
      `${restaurant.name} has no map location yet, so the delivery distance cannot be calculated. ` +
        "The restaurant owner can set it by editing the restaurant."
    );
  }
  restaurant.latitude = found[0].latitude;
  restaurant.longitude = found[0].longitude;
  await restaurant.save();
  return restaurant;
}

module.exports = { validCoords, haversineKm, quoteDelivery, ensureRestaurantCoordinates };

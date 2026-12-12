const Address = require("../models/Address");
const Restaurant = require("../models/Restaurant");
const geocoding = require("../services/geocoding");
const { asyncHandler, httpError } = require("../utils/helpers");
const { validCoords, quoteDelivery, ensureRestaurantCoordinates } = require("../utils/geo");

const MAX_ADDRESSES = 10;

// Loads one address and makes sure it belongs to the logged-in customer
async function findMine(id, user) {
  const address = await Address.findById(id);
  if (!address || String(address.customerId) !== String(user.id)) {
    throw httpError(404, "Address not found");
  }
  return address;
}

// Latitude / longitude come from the picked suggestion or map pin. If the client sent none,
// the typed address is geocoded here so an address is never stored without coordinates.
async function resolveCoordinates(body, addressText) {
  if (validCoords(body.latitude, body.longitude)) {
    return { latitude: Number(body.latitude), longitude: Number(body.longitude) };
  }
  const found = await geocoding.search(addressText, 1);
  if (!found[0]) {
    throw httpError(400, "We could not find that address on the map. Pick a suggestion or drop a pin on the map.");
  }
  return { latitude: found[0].latitude, longitude: found[0].longitude };
}

// Only one default per customer
const clearOtherDefaults = (customerId, exceptId) =>
  Address.updateMany({ customerId, _id: { $ne: exceptId }, isDefault: true }, { $set: { isDefault: false } });

// GET /api/addresses   (customer) - default first, then newest
exports.listMine = asyncHandler(async (req, res) => {
  const list = await Address.find({ customerId: String(req.user.id) }).sort({ isDefault: -1, createdAt: -1 });
  res.json(list);
});

// POST /api/addresses   (customer)
exports.create = asyncHandler(async (req, res) => {
  const customerId = String(req.user.id);
  const text = String(req.body.address || "").trim();
  if (!text) throw httpError(400, "Address is required");

  const count = await Address.countDocuments({ customerId });
  if (count >= MAX_ADDRESSES) {
    throw httpError(400, `You can save at most ${MAX_ADDRESSES} addresses. Delete one first.`);
  }

  const { latitude, longitude } = await resolveCoordinates(req.body, text);
  const makeDefault = count === 0 || req.body.isDefault === true; // the first address is always the default
  const address = await Address.create({
    customerId,
    label: req.body.label ? String(req.body.label).trim() : "",
    address: text,
    latitude,
    longitude,
    isDefault: makeDefault,
  });
  if (makeDefault) await clearOtherDefaults(customerId, address._id);
  res.status(201).json(address);
});

// PUT /api/addresses/:id   (customer)
exports.update = asyncHandler(async (req, res) => {
  const address = await findMine(req.params.id, req.user);

  if (req.body.label !== undefined) address.label = String(req.body.label || "").trim();

  if (req.body.address !== undefined) {
    const text = String(req.body.address || "").trim();
    if (!text) throw httpError(400, "Address is required");
    const textChanged = text !== address.address;
    address.address = text;
    if (validCoords(req.body.latitude, req.body.longitude)) {
      address.latitude = Number(req.body.latitude);
      address.longitude = Number(req.body.longitude);
    } else if (textChanged) {
      // new text without a new pin: look the new text up so the stored coordinates always match it
      const coords = await resolveCoordinates({}, text);
      address.latitude = coords.latitude;
      address.longitude = coords.longitude;
    }
  } else if (validCoords(req.body.latitude, req.body.longitude)) {
    address.latitude = Number(req.body.latitude);
    address.longitude = Number(req.body.longitude);
  }

  if (req.body.isDefault === true) {
    address.isDefault = true;
    await clearOtherDefaults(address.customerId, address._id);
  }
  await address.save();
  res.json(address);
});

// PATCH /api/addresses/:id/default   (customer)
exports.setDefault = asyncHandler(async (req, res) => {
  const address = await findMine(req.params.id, req.user);
  address.isDefault = true;
  await address.save();
  await clearOtherDefaults(address.customerId, address._id);
  res.json(address);
});

// DELETE /api/addresses/:id   (customer) - if the default is deleted, the newest remaining address becomes the default
exports.remove = asyncHandler(async (req, res) => {
  const address = await findMine(req.params.id, req.user);
  const wasDefault = address.isDefault;
  await address.deleteOne();
  if (wasDefault) {
    const next = await Address.findOne({ customerId: address.customerId }).sort({ createdAt: -1 });
    if (next) {
      next.isDefault = true;
      await next.save();
    }
  }
  res.json({ message: "Address deleted" });
});

// GET /api/addresses/quote?restaurantId=...   (customer)
// For every saved address: distance to the restaurant, inside the delivery radius or not, and the delivery fee.
exports.quote = asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findById(req.query.restaurantId);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  if (restaurant.isCentral) throw httpError(400, "Food delivery is available from the partner restaurants");
  await ensureRestaurantCoordinates(restaurant);

  const list = await Address.find({ customerId: String(req.user.id) });
  res.json({
    restaurant: {
      radiusKm: restaurant.deliveryRadiusKm,
      baseFee: restaurant.deliveryBaseFee,
      feePerKm: restaurant.deliveryFeePerKm,
    },
    quotes: list.map((a) => ({ addressId: String(a._id), ...quoteDelivery(restaurant, a.latitude, a.longitude) })),
  });
});

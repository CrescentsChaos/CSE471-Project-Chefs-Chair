const User = require("../models/User");
const { USER_ROLES, REGISTER_ROLES } = require("../models/User");
const Restaurant = require("../models/Restaurant");
const { asyncHandler, httpError, assertEmail } = require("../utils/helpers");
const { signAuthToken } = require("../middleware/auth");
const { sendWelcomeEmail } = require("../services/emailService");
const { ensureAdmin } = require("../utils/bootstrap");

// Finds the restaurant an owner wants (existing and not yet taken) or creates a new one
async function resolveOwnerRestaurant({ restaurantId, newRestaurant }, ownerEmail) {
  if (restaurantId) {
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) throw httpError(404, "Selected restaurant not found");
    if (restaurant.isCentral) throw httpError(403, "Chef's Table is managed by the admin");
    if (restaurant.owner) throw httpError(409, "This restaurant already has an owner");
    return { restaurant, created: false };
  }
  if (newRestaurant && String(newRestaurant.name || "").trim() && String(newRestaurant.location || "").trim()) {
    const restaurant = await Restaurant.create({
      name: String(newRestaurant.name).trim(),
      location: String(newRestaurant.location).trim(),
      cuisineType: newRestaurant.cuisineType ? String(newRestaurant.cuisineType).trim() : "",
    });
    return { restaurant, created: true };
  }
  throw httpError(400, "Owners must select an existing restaurant or create a new one");
}

// Makes the user the owner of the restaurant (atomic: only if it has no owner yet)
async function claimRestaurant(user, pending, email) {
  const claimed = await Restaurant.findOneAndUpdate(
    { _id: pending.restaurant._id, owner: null },
    { owner: user._id, ownerEmail: email, ...(pending.restaurant.email ? {} : { email }) },
    { new: true }
  );
  if (!claimed) throw httpError(409, "This restaurant already has an owner");
  user.restaurantId = claimed._id;
  await user.save();
  return claimed;
}

// POST /api/auth/register
exports.register = asyncHandler(async (req, res) => {
  const { name, email, password, role = "customer", restaurantId, newRestaurant } = req.body;

  if (!name || !String(name).trim()) {
    throw httpError(400, "Name is required");
  }
  const normalizedEmail = assertEmail(email);
  if (!password || String(password).length < 6) {
    throw httpError(400, "Password must be at least 6 characters");
  }
  if (!REGISTER_ROLES.includes(role)) {
    throw httpError(400, `role must be one of: ${REGISTER_ROLES.join(", ")}`);
  }

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw httpError(409, "An account with this email already exists");
  }

  // An owner must pick an existing (unclaimed) restaurant or create a new one
  const pending = role === "owner" ? await resolveOwnerRestaurant({ restaurantId, newRestaurant }) : null;

  let user;
  try {
    user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: User.hashPassword(password),
      role,
      restaurantId: null,
    });
    if (pending) await claimRestaurant(user, pending, normalizedEmail);
  } catch (err) {
    if (user) await User.deleteOne({ _id: user._id }).catch(() => {});
    if (pending && pending.created) await Restaurant.deleteOne({ _id: pending.restaurant._id }).catch(() => {});
    throw err;
  }

  const token = signAuthToken(user);
  await sendWelcomeEmail(user).catch((err) => console.error("Welcome email failed:", err.message));

  res.status(201).json({ token, user: user.toPublicUser() });
});

// POST /api/auth/login
exports.login = asyncHandler(async (req, res) => {
  const { email, password, role } = req.body;
  const normalizedEmail = assertEmail(email);
  if (!password) throw httpError(400, "Password is required");

  // Logging in as the configured admin: make sure that account exists and matches the env settings
  if (normalizedEmail === String(process.env.ADMIN_EMAIL || "").trim().toLowerCase()) {
    await ensureAdmin().catch((err) => console.error("Admin setup failed:", err.message));
  }

  const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
  if (!user || !user.verifyPassword(password)) {
    throw httpError(401, "Invalid email or password");
  }
  if (role && USER_ROLES.includes(role) && user.role !== role) {
    throw httpError(403, `This account is registered as a ${user.role}. Switch mode to log in.`);
  }

  if (user.role === "owner" && user.restaurantId) {
    const rest = await Restaurant.findById(user.restaurantId);
    if (rest && (!rest.ownerEmail || !rest.owner)) {
      if (!rest.owner) rest.owner = user._id;
      if (!rest.ownerEmail) rest.ownerEmail = user.email;
      if (!rest.email) rest.email = user.email;
      await rest.save().catch(() => {});
    }
  }

  const token = signAuthToken(user);
  res.json({ token, user: user.toPublicUser() });
});

// GET /api/auth/me   (protected)
exports.me = asyncHandler(async (req, res) => {
  if (/^[0-9a-fA-F]{24}$/.test(String(req.user.id))) {
    const user = await User.findById(req.user.id);
    if (!user) throw httpError(404, "Account not found");
    return res.json({ user: user.toPublicUser() });
  }
  res.json({ user: req.user });
});

// POST /api/auth/setup-restaurant   (owner without a restaurant: select an existing one or create a new one)
exports.setupRestaurant = asyncHandler(async (req, res) => {
  if (req.user.role !== "owner") throw httpError(403, "Only restaurant owners can do this");
  const user = await User.findById(req.user.id);
  if (!user) throw httpError(404, "Account not found");
  if (user.restaurantId) throw httpError(409, "You already have a restaurant");

  const pending = await resolveOwnerRestaurant(req.body || {});
  try {
    await claimRestaurant(user, pending, user.email);
  } catch (err) {
    if (pending.created) await Restaurant.deleteOne({ _id: pending.restaurant._id }).catch(() => {});
    throw err;
  }
  res.json({ token: signAuthToken(user), user: user.toPublicUser() });
});

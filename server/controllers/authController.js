const User = require("../models/User");
const { USER_ROLES } = require("../models/User");
const Restaurant = require("../models/Restaurant");
const { asyncHandler, httpError, assertEmail } = require("../utils/helpers");
const { signAuthToken } = require("../middleware/auth");
const { sendWelcomeEmail } = require("../services/emailService");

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
  if (!USER_ROLES.includes(role)) {
    throw httpError(400, `role must be one of: ${USER_ROLES.join(", ")}`);
  }

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw httpError(409, "An account with this email already exists");
  }

  let linkedRestaurant = null;
  if (role === "owner") {
    if (restaurantId) {
      linkedRestaurant = await Restaurant.findById(restaurantId);
      if (!linkedRestaurant) throw httpError(404, "Selected restaurant not found");
    } else if (newRestaurant && newRestaurant.name && newRestaurant.location) {
      linkedRestaurant = await Restaurant.create({
        name: String(newRestaurant.name).trim(),
        location: String(newRestaurant.location).trim(),
        cuisineType: newRestaurant.cuisineType ? String(newRestaurant.cuisineType).trim() : "",
        email: normalizedEmail,
        ownerEmail: normalizedEmail,
      });
    }
  }

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash: User.hashPassword(password),
    role,
    restaurantId: linkedRestaurant ? linkedRestaurant._id : null,
  });

  if (linkedRestaurant) {
    linkedRestaurant.owner = user._id;
    linkedRestaurant.ownerEmail = normalizedEmail;
    if (!linkedRestaurant.email) linkedRestaurant.email = normalizedEmail;
    await linkedRestaurant.save();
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

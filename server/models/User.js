const crypto = require("crypto");
const mongoose = require("mongoose");

// "admin" accounts are never created through sign-up (see ensureAdmin in utils/bootstrap.js)
const USER_ROLES = ["customer", "owner", "admin"];
const REGISTER_ROLES = ["customer", "owner"];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, "Name is required"], trim: true, maxlength: 120 },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, required: true, default: "customer" },
    restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", default: null },
  },
  { timestamps: true }
);

userSchema.statics.hashPassword = function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
};

userSchema.methods.verifyPassword = function verifyPassword(password) {
  if (!this.passwordHash || !this.passwordHash.includes(":")) return false;
  const [salt, keyHex] = this.passwordHash.split(":");
  const expected = Buffer.from(keyHex, "hex");
  const actual = crypto.scryptSync(String(password), salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

userSchema.methods.toPublicUser = function toPublicUser() {
  return {
    id: String(this._id),
    _id: String(this._id),
    name: this.name,
    email: this.email,
    role: this.role,
    restaurantId: this.restaurantId ? String(this.restaurantId) : null,
  };
};

module.exports = mongoose.model("User", userSchema);
module.exports.USER_ROLES = USER_ROLES;
module.exports.REGISTER_ROLES = REGISTER_ROLES;

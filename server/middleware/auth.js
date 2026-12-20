const crypto = require("crypto");

const JWT_SECRET = process.env.JWT_SECRET || "chefs-chair-dev-jwt-secret";
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}

function signAuthToken(user) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = base64UrlEncode(
    JSON.stringify({
      id: String(user.id || user._id),
      role: user.role,
      email: user.email,
      name: user.name,
      restaurantId: user.restaurantId ? String(user.restaurantId) : null,
      iat: nowSec,
      exp: nowSec + TOKEN_TTL_SECONDS,
    })
  );
  const sig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${header}.${payload}.${sig}`;
}

function verifyAuthToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const [header, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error("Invalid token signature");
  }

  const parsed = JSON.parse(base64UrlDecode(payload));
  if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Token expired");
  }
  return parsed;
}

// Reads Bearer JWT when present; keeps x-user-id / x-user-role compatibility for dev scripts.
const protect = (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    try {
      const payload = verifyAuthToken(token);
      req.user = {
        id: payload.id,
        role: payload.role,
        email: payload.email || "",
        name: payload.name || "",
        restaurantId: payload.restaurantId || null,
      };
      return next();
    } catch {
      return res.status(401).json({ message: "Invalid or expired authentication token" });
    }
  }

  // The x-user-id / x-user-role headers are only a local-development shortcut. They must never
  // be trusted on a deployed server, otherwise anyone could send "x-user-role: admin".
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
    return res.status(401).json({ message: "Please log in to continue" });
  }
  const id = req.headers["x-user-id"] || "dev-owner";
  const role = req.headers["x-user-role"] || "owner";
  req.user = { id, role }; // role: 'customer' | 'owner' | 'admin'
  next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: "You do not have permission to do this" });
  }
  next();
};

module.exports = { protect, requireRole, signAuthToken, verifyAuthToken };

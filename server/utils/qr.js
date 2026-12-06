const crypto = require("crypto");
const QrCode = require("../models/QrCode");

// Free QR code API (no key needed). Can be swapped via QR_API_URL in .env.
const QR_API_URL = process.env.QR_API_URL || "https://api.qrserver.com/v1/create-qr-code/";
const PREFIX = "CT1"; // format version of the text inside the QR code

// Text stored inside the QR code: CT1|<reference>|<token>
const buildPayload = (reference, token) => `${PREFIX}|${reference}|${token}`;

// Parse scanned / typed text. Returns { reference, token } or null if it is not one of our codes.
function parsePayload(text) {
  const parts = String(text || "").trim().split("|");
  if (parts.length !== 3 || parts[0].toUpperCase() !== PREFIX) return null;
  const reference = parts[1].toUpperCase();
  const token = parts[2].toLowerCase();
  if (!/^(RSV|ORD)-[0-9A-F]{8}$/.test(reference) || !/^[0-9a-f]{32}$/.test(token)) return null;
  return { reference, token };
}

function tokenMatches(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Ask the external API for the PNG. Returns a data URL ("data:image/png;base64,...").
async function fetchQrImage(text) {
  const url = `${QR_API_URL}?size=300x300&margin=10&format=png&data=${encodeURIComponent(text)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`QR API responded with ${res.status}`);
    if (!(res.headers.get("content-type") || "").startsWith("image/")) {
      throw new Error("QR API did not return an image");
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    return `data:image/png;base64,${buffer.toString("base64")}`;
  } finally {
    clearTimeout(timer);
  }
}

// Read an existing code (never creates one). If the QR API was down when the code was made, the image is fetched now.
async function findQr(kind, refId) {
  const qr = await QrCode.findOne({ kind, refId });
  if (qr && !qr.image) {
    try {
      qr.image = await fetchQrImage(buildPayload(qr.reference, qr.token));
      await qr.save();
    } catch (err) {
      console.error("QR API retry failed:", err.message);
    }
  }
  return qr;
}

// Create the QR code of a reservation/order (called when it is confirmed). Calling it again returns the same code. Safe to call repeatedly:
// the same booking always gets the same code (so a used code can never be "refreshed" into a new one).
async function issueQr(kind, refId) {
  let qr = await QrCode.findOne({ kind, refId });
  let fresh = false;

  if (!qr) {
    const reference = `${kind === "reservation" ? "RSV" : "ORD"}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const token = crypto.randomBytes(16).toString("hex");
    let image = "";
    try {
      image = await fetchQrImage(buildPayload(reference, token));
    } catch (err) {
      console.error("QR API failed (will retry next time the code is requested):", err.message);
    }
    try {
      qr = await QrCode.create({ kind, refId, reference, token, image });
      fresh = true;
    } catch (err) {
      if (err.code !== 11000) throw err;
      qr = await QrCode.findOne({ kind, refId }); // created at the same moment by another request
      if (!qr) throw err;
    }
  }

  if (!qr.image && !fresh) {
    try {
      qr.image = await fetchQrImage(buildPayload(qr.reference, qr.token));
      await qr.save();
    } catch (err) {
      console.error("QR API retry failed:", err.message);
    }
  }
  return qr;
}

module.exports = { issueQr, findQr, parsePayload, tokenMatches, buildPayload };

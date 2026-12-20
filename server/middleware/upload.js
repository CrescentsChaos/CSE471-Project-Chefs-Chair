const multer = require('multer');
const path = require('path');
const os = require('os');
const fs = require('fs');

// Vercel's filesystem is read-only except /tmp (and /tmp is not persistent).
const UPLOAD_DIR = process.env.VERCEL ? os.tmpdir() : path.join(__dirname, '..', 'uploads');
if (!process.env.VERCEL) {
  try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (_) {}
}

// A destination *function* (not a string) so multer doesn't mkdir at require-time
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `dish-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) return cb(null, true);
  cb(new Error('Only JPG, PNG or WEBP images are allowed'));
};

// The form field name for the image must be "image"
module.exports = multer({ storage, fileFilter, limits: { fileSize: 2 * 1024 * 1024 } }).single('image');

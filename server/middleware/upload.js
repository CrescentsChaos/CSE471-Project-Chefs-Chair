const multer = require('multer');
const StoredImage = require('../models/StoredImage');

const fileFilter = (req, file, cb) => {
  if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) return cb(null, true);
  cb(new Error('Only JPG, PNG or WEBP images are allowed'));
};

// Keep the file in memory, then save it to MongoDB (no disk needed, works on Vercel)
// The form field name for the image must be "image"
const parse = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 },
}).single('image');

// After this runs, req.file.publicPath is the URL to store on the dish, e.g. "/api/images/<id>"
function saveToDb(req, res, next) {
  if (!req.file) return next();
  StoredImage.create({ data: req.file.buffer, contentType: req.file.mimetype })
    .then((img) => {
      req.file.publicPath = `/api/images/${img._id}`;
      req.file.buffer = undefined; // free the memory
      next();
    })
    .catch(next);
}

module.exports = [parse, saveToDb];

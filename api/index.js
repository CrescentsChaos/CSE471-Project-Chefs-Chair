// Vercel serverless entry: exposes the Express app from /server as the /api function.
// If the app crashes while loading, answer with the error as JSON instead of a blank 500.
let handler;
try {
  handler = require("../server/app").app;
} catch (err) {
  console.error("API failed to start:", err);
  handler = (req, res) => {
    res.status(500).json({ message: `API failed to start: ${err.message}` });
  };
}
module.exports = handler;

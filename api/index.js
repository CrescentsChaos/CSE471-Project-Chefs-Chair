// Vercel serverless entry: exposes the Express app from /server as the /api function
module.exports = require("../server/app").app;

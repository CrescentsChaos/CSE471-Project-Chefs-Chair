require("dotenv").config();
const { app, connectDb } = require("./app");
const { startWaitlistSweeper } = require("./services/waitlist");

const PORT = process.env.PORT || 1530;
connectDb()
  .then(() => {
    startWaitlistSweeper();
    app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("MongoDB connection failed:", err.message);
    process.exit(1);
  });

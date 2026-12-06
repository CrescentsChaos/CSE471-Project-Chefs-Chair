// WEATHER FEATURE controller: three small endpoints.
const Restaurant = require("../models/Restaurant");
const Reservation = require("../models/Reservation");
const WeatherLog = require("../models/WeatherLog");
const WeatherForecast = require("../models/WeatherForecast");
const { ACTIVE_RESERVATION_STATUSES } = require("../models/Reservation");
const { asyncHandler, httpError, assertRestaurantOwner } = require("../utils/helpers");
const { getForecastFor, getOutlook } = require("../services/weatherService");

const OUTDOOR_AREAS = ["outdoor", "rooftop"];

// Save one WeatherLog document for every lookup (never breaks the request if saving fails)
const saveLog = async (req, data) => {
  try {
    await WeatherLog.create({
      requestedBy: req.headers["x-user-id"] || "guest",
      role: req.headers["x-user-role"] || "guest",
      ...data,
    });
  } catch (err) {
    console.error("Could not save weather log:", err.message);
  }
};

const findRestaurant = async (id) => {
  const restaurant = await Restaurant.findById(id);
  if (!restaurant) throw httpError(404, "Restaurant not found");
  return restaurant;
};

// GET /api/weather/forecast?restaurantId=&date=YYYY-MM-DD&time=HH:mm   (booking page)
exports.getForecast = asyncHandler(async (req, res) => {
  const { restaurantId, date, time } = req.query;
  if (!restaurantId || !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !/^\d{2}:\d{2}$/.test(time || "")) {
    throw httpError(400, "restaurantId, date (YYYY-MM-DD) and time (HH:mm) are required");
  }
  const restaurant = await findRestaurant(restaurantId);
  const { city, forecast, source } = await getForecastFor(restaurant, date, time);

  await saveLog(req, {
    restaurant: restaurant._id, kind: "forecast", date, time, source, city,
    available: Boolean(forecast),
    result: forecast && {
      temp: forecast.temp, rainChance: forecast.rainChance, windKmh: forecast.windKmh,
      description: forecast.description, risk: forecast.risk, warnings: forecast.warnings,
    },
  });

  if (!forecast) {
    return res.json({ available: false, city, source, message: "Forecast is only available for the next 5 days." });
  }
  res.json({ available: true, city, source, date, time, forecast });
});

// GET /api/weather/outlook?restaurantId=   (weather page: next 5 days)
exports.getOutlook = asyncHandler(async (req, res) => {
  const restaurant = await findRestaurant(req.query.restaurantId);
  const outlook = await getOutlook(restaurant);
  await saveLog(req, {
    restaurant: restaurant._id, kind: "outlook", source: outlook.source, city: outlook.city,
    resultCount: outlook.days.reduce((n, d) => n + d.slots.length, 0),
  });
  res.json(outlook);
});

// GET /api/weather/owner/:restaurantId   (owner dashboard)
// Upcoming Pending/Confirmed reservations that sit at an outdoor or rooftop table, each with its forecast.
exports.getOwnerWeather = asyncHandler(async (req, res) => {
  const restaurant = await assertRestaurantOwner(req.params.restaurantId, req.user);

  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const reservations = await Reservation.find({
    restaurant: restaurant._id,
    date: { $gte: today },
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  }).sort({ date: 1, startTime: 1 });

  const outdoor = [];
  let source = "database";
  let city = "";
  for (const r of reservations) {
    const table = restaurant.tables.id(r.tableId);
    const area = table ? table.seatingArea : r.seatingPreference;
    if (!OUTDOOR_AREAS.includes(area)) continue;
    const found = await getForecastFor(restaurant, r.date, r.startTime);
    const forecast = found.forecast;
    source = found.source;
    city = found.city;
    outdoor.push({
      _id: r._id,
      customerName: r.customerName,
      date: r.date,
      startTime: r.startTime,
      partySize: r.partySize,
      status: r.status,
      tableLabel: r.tableLabel,
      seatingArea: area,
      forecast, // null when the date is more than 5 days away
    });
    if (outdoor.length >= 30) break;
  }
  await saveLog(req, { restaurant: restaurant._id, kind: "owner", source, city, resultCount: outdoor.length });
  res.json(outdoor);
});

// GET /api/weather/logs/:restaurantId   (owner: latest lookups + how many forecasts are saved)
exports.getLogs = asyncHandler(async (req, res) => {
  const restaurant = await assertRestaurantOwner(req.params.restaurantId, req.user);
  const [logs, savedForecasts, totalLookups] = await Promise.all([
    WeatherLog.find({ restaurant: restaurant._id }).sort({ createdAt: -1 }).limit(15).lean(),
    WeatherForecast.countDocuments({ restaurant: restaurant._id }),
    WeatherLog.countDocuments({ restaurant: restaurant._id }),
  ]);
  res.json({ savedForecasts, totalLookups, logs });
});

// WEATHER FEATURE (Module 2, Feature 3) - talks to the OpenWeatherMap free API.
// Uses two free endpoints:
//   1. Geocoding   -> turns a place name into latitude / longitude
//   2. 5-day forecast (every 3 hours) -> temperature, rain chance, wind
// No extra npm package needed (uses Node's built-in fetch).
//
// DATABASE: every forecast fetched from OpenWeather is saved in MongoDB (WeatherForecast model).
// Repeat lookups are answered from MongoDB while the saved data is fresh (< 15 min),
// and if OpenWeather cannot be reached the last saved forecast is used as a backup.
const WeatherForecast = require("../models/WeatherForecast");

const API = "https://api.openweathermap.org";
const cache = new Map(); // only used for geocoding (place name -> coordinates)
const CACHE_MINUTES = 15;

// ---------- small helpers ----------
async function fetchJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      res.status === 401
        ? "OpenWeather API key is not active yet or is wrong (new keys can take up to 2 hours)"
        : data.message || "Weather service error"
    );
    err.status = res.status === 401 ? 503 : 502;
    throw err;
  }
  return data;
}

async function cachedGet(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.time < CACHE_MINUTES * 60 * 1000) return hit.data;
  const data = await fetchJson(url);
  cache.set(url, { time: Date.now(), data });
  return data;
}

const getKey = () => {
  const key = process.env.OPENWEATHER_API_KEY;
  if (!key) {
    const err = new Error("Weather is not set up: add OPENWEATHER_API_KEY to server/.env");
    err.status = 503;
    throw err;
  }
  return key;
};

const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// ---------- 1. place name -> coordinates ----------
async function geocode(place) {
  const url = `${API}/geo/1.0/direct?q=${encodeURIComponent(place)}&limit=1&appid=${getKey()}`;
  const data = await cachedGet(url);
  return data[0] ? { lat: data[0].lat, lon: data[0].lon, name: data[0].name } : null;
}

// Which coordinates do we use for this restaurant?
//  1. WEATHER_LAT + WEATHER_LON in .env (exact, best)
//  2. Chef's Table (central restaurant, its address is not a real place) -> WEATHER_CITY from .env
//  3. Other restaurants -> geocode the address, but ONLY accept it if the found name really appears
//     in the address (OpenWeather matches loosely and can return an unrelated village)
//  4. otherwise WEATHER_CITY
async function getCoordinates(restaurant) {
  const { WEATHER_LAT, WEATHER_LON } = process.env;
  if (WEATHER_LAT && WEATHER_LON) return { lat: Number(WEATHER_LAT), lon: Number(WEATHER_LON) };

  if (!restaurant.isCentral) {
    const found = await geocode(restaurant.location);
    const address = restaurant.location.toLowerCase();
    if (found && address.includes(found.name.toLowerCase())) return found;
  }
  return geocode(process.env.WEATHER_CITY || "Dhaka,BD");
}

// ---------- 2. coordinates -> list of 3-hour forecast slots ----------
// Judges one slot: returns risk ("good" | "caution" | "bad") and a list of warnings
function judge({ id, rainChance, windKmh, temp }) {
  const warnings = [];
  let risk = "good";
  const raise = (level) => {
    if (level === "bad" || risk === "good") risk = level;
  };

  if (id >= 200 && id < 300) { warnings.push("Thunderstorm expected"); raise("bad"); }
  else if (rainChance >= 60 || (id >= 500 && id < 600 && rainChance >= 40)) { warnings.push(`Rain is likely (${rainChance}%)`); raise("bad"); }
  else if (rainChance >= 30) { warnings.push(`Chance of showers (${rainChance}%)`); raise("caution"); }

  if (windKmh >= 50) { warnings.push(`Strong wind (${windKmh} km/h)`); raise("bad"); }
  else if (windKmh >= 30) { warnings.push(`Windy (${windKmh} km/h)`); raise("caution"); }

  if (temp >= 38) { warnings.push(`Very hot (${temp}°C)`); raise("caution"); }
  if (temp <= 8) { warnings.push(`Cold (${temp}°C)`); raise("caution"); }

  return { risk, warnings };
}

// Gets the forecast slots for a restaurant.  Returns { city, slots, source }
//   source = "database"        -> saved in MongoDB less than 15 minutes ago
//   source = "openweather"     -> just fetched live from OpenWeather and saved to MongoDB
//   source = "database-backup" -> OpenWeather failed, older saved data was used
async function loadSlots(restaurant) {
  const nowMs = Date.now();
  const fresh = new Date(nowMs - CACHE_MINUTES * 60 * 1000);

  // Which place are we showing the weather for? (saved rows must be for this exact place)
  const coords = await getCoordinates(restaurant);
  if (!coords) throw Object.assign(new Error("Could not find the restaurant location"), { status: 502 });
  const where = { restaurant: restaurant._id, lat: coords.lat, lon: coords.lon };

  // 1. fresh data for this place already in MongoDB?
  const saved = await WeatherForecast.find({ ...where, fetchedAt: { $gte: fresh } }).sort({ localMs: 1 }).lean();
  if (saved.length > 0) return { city: saved[0].city, slots: saved, source: "database" };

  // 2. ask OpenWeather and save the result
  try {
    const { city, slots } = await fetchLiveSlots(coords);
    // forget rows saved for a different place (e.g. an old wrong location)
    await WeatherForecast.deleteMany({ restaurant: restaurant._id, $or: [{ lat: { $ne: coords.lat } }, { lon: { $ne: coords.lon } }] });
    await WeatherForecast.bulkWrite(
      slots.map((s) => ({
        updateOne: {
          filter: { restaurant: restaurant._id, date: s.date, time: s.time },
          update: { $set: { ...s, ...where, city, fetchedAt: new Date() } },
          upsert: true,
        },
      }))
    );
    // tidy up: remove saved slots older than 1 day
    await WeatherForecast.deleteMany({ restaurant: restaurant._id, localMs: { $lt: nowMs - 24 * 60 * 60 * 1000 } });
    return { city, slots, source: "openweather" };
  } catch (err) {
    // 3. OpenWeather failed -> use older rows saved for this same place
    const old = await WeatherForecast.find(where).sort({ localMs: 1 }).lean();
    if (old.length > 0) return { city: old[0].city, slots: old, source: "database-backup" };
    throw err;
  }
}

async function fetchLiveSlots(coords) {
  const url = `${API}/data/2.5/forecast?lat=${coords.lat}&lon=${coords.lon}&units=metric&appid=${getKey()}`;
  const data = await fetchJson(url);
  const tz = data.city?.timezone || 0; // seconds ahead of UTC

  const slots = data.list.map((item) => {
    const localMs = (item.dt + tz) * 1000; // "local clock" time stored as if it were UTC
    const iso = new Date(localMs).toISOString(); // e.g. 2026-12-07T15:00:00.000Z
    const w = item.weather[0] || {};
    const slot = {
      date: iso.slice(0, 10),
      time: iso.slice(11, 16),
      localMs,
      temp: Math.round(item.main.temp),
      feelsLike: Math.round(item.main.feels_like),
      humidity: item.main.humidity,
      rainChance: Math.round((item.pop || 0) * 100),
      windKmh: Math.round(item.wind.speed * 3.6), // m/s -> km/h
      description: w.description || "",
      weatherId: w.id || 800,
      isNight: (w.icon || "").endsWith("n"),
    };
    return { ...slot, ...judge({ id: slot.weatherId, ...slot }) };
  });

  return { city: coords.name || data.city?.name || "", slots };
}

// ---------- 3. what the controllers use ----------
// Forecast closest to a reservation date + time (returns null if outside the 5-day range)
async function getForecastFor(restaurant, date, time) {
  const { city, slots, source } = await loadSlots(restaurant);
  const target = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5));
  let best = null;
  for (const s of slots) {
    if (!best || Math.abs(s.localMs - target) < Math.abs(best.localMs - target)) best = s;
  }
  if (!best || Math.abs(best.localMs - target) > 2 * 60 * 60 * 1000) return { city, forecast: null, source };
  return { city, forecast: best, source };
}

// Next ~5 days grouped by date, only the slots inside opening hours
async function getOutlook(restaurant) {
  const { city, slots, source } = await loadSlots(restaurant);
  const open = toMinutes(restaurant.openingHours?.open || "10:00") - 90;
  const close = toMinutes(restaurant.openingHours?.close || "22:00");
  const days = {};
  for (const s of slots) {
    const m = toMinutes(s.time);
    if (m < open || m > close) continue;
    (days[s.date] = days[s.date] || []).push(s);
  }
  return { city, source, days: Object.keys(days).sort().map((date) => ({ date, slots: days[date] })) };
}

module.exports = { getForecastFor, getOutlook };

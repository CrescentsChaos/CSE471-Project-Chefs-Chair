// DELIVERY ADDRESS FEATURE - talks to the free OpenStreetMap Nominatim geocoding API (no key needed).
//   search(text)        -> address auto-complete suggestions with latitude / longitude
//   reverse(lat, lng)   -> the address text for a dropped map pin
// Nominatim's usage policy: max 1 request per second and an identifying User-Agent, so requests are
// queued one second apart and answers are cached. Uses Node's built-in fetch (no extra npm package).
const BASE = (process.env.GEO_API_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const USER_AGENT = process.env.GEO_USER_AGENT || "ChefsChair/1.0 (restaurant course project)";
const MIN_GAP_MS = 1100;
const CACHE_MS = 10 * 60 * 1000;

const cache = new Map(); // url -> { time, data }
let queue = Promise.resolve();
let lastCallAt = 0;

const geoError = (message, status = 502) => Object.assign(new Error(message), { status });

// Runs requests one after another, at least MIN_GAP_MS apart
function throttled(task) {
  const run = queue.then(async () => {
    const wait = lastCallAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    return task();
  });
  queue = run.catch(() => {}); // a failed request must not block the next ones
  return run;
}

async function getJson(path) {
  const url = `${BASE}${path}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.time < CACHE_MS) return hit.data;

  const data = await throttled(async () => {
    let res;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Accept-Language": "en" },
        signal: AbortSignal.timeout(8000),
      });
    } catch (e) {
      throw geoError("The address service could not be reached. Please try again in a moment.");
    }
    if (!res.ok) throw geoError("The address service is busy right now. Please try again in a moment.");
    return res.json();
  });

  if (cache.size > 500) cache.clear();
  cache.set(url, { time: Date.now(), data });
  return data;
}

// Free text -> up to 5 matching places: [{ label, latitude, longitude }]
async function search(text, limit = 5) {
  const q = String(text || "").trim();
  if (q.length < 3) return [];
  const params = new URLSearchParams({ format: "jsonv2", q, limit: String(limit), addressdetails: "0" });
  const countries = process.env.GEO_COUNTRY_CODES === undefined ? "bd" : process.env.GEO_COUNTRY_CODES;
  if (countries.trim()) params.set("countrycodes", countries.trim());
  const data = await getJson(`/search?${params.toString()}`);
  if (!Array.isArray(data)) return [];
  return data
    .map((p) => ({ label: p.display_name, latitude: Number(p.lat), longitude: Number(p.lon) }))
    .filter((p) => p.label && Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
}

// Map pin -> { label, latitude, longitude }. If nothing is found the label is empty.
async function reverse(latitude, longitude) {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(latitude),
    lon: String(longitude),
    zoom: "18",
  });
  const data = await getJson(`/reverse?${params.toString()}`);
  return { label: data && !data.error && data.display_name ? data.display_name : "", latitude, longitude };
}

module.exports = { search, reverse };

# Chef's Chair

Restaurant platform with **one central restaurant, Chef's Table, that has all the seats**. Customers book a seat there,
then order food from the partner restaurants and have it delivered to their seat (or pick it up).

Stack: React (Vite) + TailwindCSS, Node + Express, MongoDB + Mongoose.

## Getting Started

### 1. Server
```bash
cd server
cp .env.example .env   # set MONGO_URI (and optionally SMTP_*)
npm install
npm run dev            # http://localhost:1530
```
On first start the server creates Chef's Table with a starter floor plan (6 tables, 10:00-22:00).
Edit its tables in **Owner Mode -> Seats, Tables & Waitlist**.

### 2. Client
```bash
cd client
npm install
npm run dev            # http://localhost:5173
```

## How it works

- **Seats**: only Chef's Table can be reserved. Partner restaurants have menus and orders, not tables.
- **Orders**: a customer orders from one partner restaurant, chooses *deliver to my seat* (needs a Chef's Table booking) or *pickup*.
  The restaurant confirms or declines the order.
- **Waitlist**: if no table fits the date/time/party size, the customer can join the waitlist for that slot and sees their queue
  position. When a table is freed (cancellation, decline, change of booking, new table), the first waiting customer whose request
  fits gets an in-app notification and an email, and the table is **held for 15 minutes** (`WAITLIST_OFFER_MINUTES`).
  If they do not confirm in time, the table passes to the next customer. Customers can leave at any time (My Reservations).
  Confirming creates a Confirmed reservation.
- **QR codes**: created once, at the moment a reservation or order is **confirmed** (never while just viewing). The server calls the free QR API
  (`api.qrserver.com`, no key) with `CT1|<reference>|<token>`. The image is shown in My Reservations / My Orders and attached to the
  confirmation email. Staff open **Scan QR** in Owner Mode (or `<site address>/#scan`): camera (Chrome/Edge/Android) or scanner/paste. A valid code checks in the
  reservation (today only) or marks the order handed over. **Each code works once.**
- **Notifications**: bell icon in the header (polls every 20 s).

## Email

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in `server/.env`. Without `SMTP_HOST`, emails are printed in
the server console instead (handy for development).

## Logo and background

Owner Mode shows **Change logo** and **Change background** on the home picture (and a button to go back to the default).
Uploads are PNG/JPG/WEBP, up to 5 MB, stored in `server/uploads`. The defaults are `client/public/logo.svg` and `hero.svg`.

## Auth

Still the temporary dev auth (`x-user-id` / `x-user-role` headers). When real login lands, only `server/middleware/auth.js` changes.
Restrict `/api/qr/verify` and the owner routes to real staff accounts at that point.

## Weather Forecast for Rooftop / Outdoor Seating (Module 2, Feature 3)

Uses the free **OpenWeatherMap** API (geocoding + 5-day / 3-hour forecast). Set `OPENWEATHER_API_KEY` (and optionally `WEATHER_CITY`) in `server/.env`.
New keys can take up to ~2 hours to activate.

| Where | File |
| --- | --- |
| API logic | `server/services/weatherService.js` |
| Mongoose models | `server/models/WeatherForecast.js`, `server/models/WeatherLog.js` |
| Endpoints | `server/controllers/weatherController.js`, `server/routes/weatherRoutes.js` (`/api/weather/...`) |
| Customer booking page | `client/src/weather/WeatherBanner.jsx` (inside `TableReservationModal`) |
| Weather page | `client/src/weather/WeatherPage.jsx` (Home -> "Weather") |
| Owner dashboard | `client/src/weather/OwnerWeatherPanel.jsx` (inside `OwnerReservationsPage`) |
| Shared bits / API calls | `client/src/weather/weatherUi.jsx`, `weatherApi.js` |

Rules (edit `judge()` in `weatherService.js`): rain chance >= 60% or thunderstorm or wind >= 50 km/h = **bad** (indoor table offered);
rain >= 30% or wind >= 30 km/h or extreme temperature = **caution**.

**Database (MongoDB `chefs-chair`, see it in Compass):**
- `weatherforecasts` - every forecast slot fetched from OpenWeather is saved (one document per restaurant + date + time).
  Repeat lookups are answered from here while the data is under 15 minutes old; if OpenWeather is unreachable, the last saved forecast is used.
- `weatherlogs` - one document for **every** weather lookup (booking page, weather page, owner dashboard): who asked, date/time,
  what was shown, and `source` (`openweather`, `database` or `database-backup`).
- The owner dashboard shows a "MongoDB: N forecasts saved · N lookups logged" line that expands into the latest lookups.

**Weather location:** Chef's Table uses `WEATHER_CITY` (default `Dhaka,BD`) from `server/.env`, or exact `WEATHER_LAT` / `WEATHER_LON` if you set them.
Other restaurants use their address only when the map finds a place whose name appears in that address; otherwise `WEATHER_CITY` is used.

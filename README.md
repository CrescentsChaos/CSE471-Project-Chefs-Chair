# Chef's Chair

Restaurant platform with **one central restaurant, Chef's Table, that has all the seats**. Customers book a seat there,
then order food from the partner restaurants and have it delivered to their seat (or pick it up).

Stack: React (Vite) + TailwindCSS, Node + Express, MongoDB + Mongoose.

## Getting Started

### 1. Server
```bash
cd server
cp .env.example .env   # set MONGO_URI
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
- **Waitlist**: if every table is booked for a time slot, the booking form still lists that slot as "Full" and the customer can join
  the waitlist for it and sees their queue position. When a table is freed (cancellation, decline, change of booking, new table),
  the first waiting customer whose request fits gets an in-app notification, and the table is **held for 15 minutes** (`WAITLIST_OFFER_MINUTES`).
  If they do not confirm in time, the table passes to the next customer. Customers can leave at any time (My Reservations).
  Confirming creates a Confirmed reservation.
- **QR codes**: created once, at the moment a reservation or order is **confirmed** (never while just viewing). The server calls the free QR API
  (`api.qrserver.com`, no key) with `CT1|<reference>|<token>`. The image is shown in My Reservations / My Orders. Staff open **Scan QR** in Owner Mode (or `<site address>/#scan`): camera (Chrome/Edge/Android) or scanner/paste. A valid code checks in the
  reservation (today only) or marks the order handed over. **Each code works once.**
- **Notifications**: bell icon in the header (polls every 20 s).

## Logo and background

The pictures are fixed PNG files in `client/public`: `logo.png`, `logo-mark.png` and `hero.png` (the home background).
Replace those files to change them.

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

## Delivery Address & Coordinates (free external API)

Uses the free **OpenStreetMap Nominatim** geocoding API (no key) for address auto-complete and pin lookups, and **Leaflet + OpenStreetMap tiles** for the map.

- **My Addresses** (Home page / menu page): customers save up to 10 delivery addresses, edit or delete them, and set one **default**
  (the first address is the default automatically; deleting the default promotes the newest remaining one).
- **Adding an address**: type in the box and pick an auto-complete suggestion, **or** click the map and drag the pin. Either way the
  latitude / longitude are stored with the address. The address text stays editable (e.g. to add a flat number).
- **Ordering**: delivery (ASAP, scheduled and recurring) uses a saved address. Each address shows its distance from the restaurant and the
  delivery fee; addresses **outside the restaurant's delivery radius cannot be chosen**, and the server re-checks this on every order and reschedule.
  Delivering to a Chef's Chair seat, and pickup, have no address and no fee.
- **Fee**: `base fee + fee per km x distance`, rounded to a whole amount. Distance is the straight-line (great-circle) distance in km.
  The order stores the address snapshot, coordinates, `distanceKm`, `subtotal`, `deliveryFee` and `total` (= subtotal + fee).
- **Owner setup**: in *Add / Edit restaurant -> Delivery area*: latitude, longitude ("Find on map from address" fills them), delivery radius (default 10 km),
  base fee (default 30) and fee per km (default 10). If the coordinates are left empty, the restaurant's address is looked up when it is saved
  (and again at the first delivery order). Restaurants created before this feature get their coordinates that way, or set them by hand.

| Where | File |
| --- | --- |
| Geocoding API calls (throttled to 1 request/s, cached) | `server/services/geocoding.js` |
| Distance, radius check, fee | `server/utils/geo.js` |
| Address model / controller / routes | `server/models/Address.js`, `server/controllers/addressController.js`, `server/routes/addressRoutes.js` (`/api/addresses`) |
| Geocoding proxy for the browser | `server/routes/geoRoutes.js` (`/api/geo/search`, `/api/geo/reverse`) |
| Order checks and fee | `server/controllers/orderController.js` (`resolveDeliveryAddress`) |
| Add / edit address + map | `client/src/components/AddressFormModal.jsx` |
| Address picker with distance and fee | `client/src/components/DeliveryAddressChooser.jsx` (used in `OrderModal` and the reschedule dialog) |
| My Addresses page | `client/src/pages/CustomerAddressesPage.jsx` |

Optional `server/.env` settings: `GEO_COUNTRY_CODES` (default `bd`; set it empty to search worldwide), `GEO_USER_AGENT` (put your contact
email in it, as the Nominatim usage policy asks), `GEO_API_URL`. Run `npm install` in `client/` again (new dependency: `leaflet`).

## Rewards, promos & reviews

- **Rewards**: points are earned on completed orders and attended visits; at checkout a customer can enter a promo code and/or spend points. The discount applies to the dishes only (not the delivery fee). Rates and promos are managed on the *Rewards* page. Files: `server/services/rewards.js`, `server/models/Rewards.js`, `server/routes/rewardRoutes.js`, `client/src/rewards/`.
- **Reviews**: customers can rate a restaurant or a dish after a completed order; owners can reply. Files: `server/models/Review.js`, `server/routes/reviewRoutes.js`, `client/src/reviews/`.

## Receipt download

Once an order is **Completed** (or Delivered), *My Orders* shows a **Download Receipt (PDF)** button. It can be used again at any time.

The receipt shows: receipt number (`CC-YYYYMMDD-XXXXXX`, always the same for the same order), date and time, restaurant name, each dish with quantity, price and line amount, subtotal, promo discount / reward points used, delivery fee and the total paid.

| Where | File |
| --- | --- |
| PDF layout (uses `pdfkit`) | `server/services/receipt.js` |
| `GET /api/orders/:id/receipt` (own, finished orders only) | `server/controllers/orderController.js` (`downloadReceipt`), `server/routes/orderRoutes.js` |
| Download button | `client/src/pages/CustomerOrdersPage.jsx`, `client/src/api/reservationApi.js` (`downloadReceipt`) |

Orders now store `discount` (promo + points); `total = subtotal + deliveryFee - discount`. Run `npm install` in `server/` again (new dependency: `pdfkit`). The PDF uses "BDT" instead of the taka sign, and the built-in PDF font only draws Latin characters.

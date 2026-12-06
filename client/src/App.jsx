import { useEffect, useState } from "react";
import * as api from "./api";
import RestaurantCard from "./components/RestaurantCard.jsx";
import RestaurantForm from "./components/RestaurantForm.jsx";
import TableReservationModal from "./components/TableReservationModal.jsx";
import CustomerMenuPage from "./pages/CustomerMenuPage.jsx";
import OwnerMenuPage from "./pages/OwnerMenuPage.jsx";
import CustomerReservationsPage from "./pages/CustomerReservationsPage.jsx";
import OwnerReservationsPage from "./pages/OwnerReservationsPage.jsx";
import CustomerOrdersPage from "./pages/CustomerOrdersPage.jsx";
import OwnerOrdersPage from "./pages/OwnerOrdersPage.jsx";
import ScanPage from "./pages/ScanPage.jsx";
import WeatherPage from "./weather/WeatherPage.jsx"; // Weather feature
import NotificationBell from "./components/NotificationBell.jsx";
import BrandingControls from "./components/BrandingControls.jsx";
import BrandLogo from "./components/BrandLogo.jsx";
import { fetchBranding } from "./api/reservationApi";
import { BRAND } from "./constants";

export default function App() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new, {...} = edit
  const [modeFilter, setModeFilter] = useState("all"); // 'all' | 'customer' | 'owner'

  // Active sub-page views:
  // null -> dashboard
  // { type: 'menu', restaurant, mode: 'customer' | 'owner' }
  // { type: 'my-reservations' } | { type: 'my-orders' }
  // { type: 'owner-reservations', restaurant }  (Chef's Table: seats, tables, waitlist)
  // { type: 'owner-orders', restaurant }        (partner restaurant orders)
  // { type: 'scan' }                            (staff QR scanner)
  // The staff scanner can also be opened directly at  <site address>/#scan
  const [activeView, setActiveView] = useState(() =>
    window.location.hash === "#scan" ? { type: "scan" } : null
  );
  const [reservingRestaurant, setReservingRestaurant] = useState(null);

  // Custom logo / background set by the owner ("" = use the default pictures in /public)
  const [branding, setBranding] = useState({ logo: "", hero: "" });
  const logoSrc = branding.logo || BRAND.logo;
  const heroSrc = branding.hero || BRAND.hero;

  useEffect(() => {
    fetchBranding()
      .then(setBranding)
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .getRestaurants()
      .then(setRestaurants)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (data) => {
    if (data._id) {
      const updated = await api.updateRestaurant(data._id, data);
      setRestaurants((list) => list.map((r) => (r._id === updated._id ? updated : r)));
    } else {
      const created = await api.createRestaurant(data);
      setRestaurants((list) => [created, ...list]);
    }
    setEditing(null);
  };

  const handleDelete = async (id) => {
    try {
      await api.deleteRestaurant(id);
      setRestaurants((list) => list.filter((r) => r._id !== id));
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRestaurantUpdated = (updated) => {
    setRestaurants((list) => list.map((r) => (r._id === updated._id ? updated : r)));
    setActiveView((prev) =>
      prev && prev.restaurant && prev.restaurant._id === updated._id
        ? { ...prev, restaurant: updated }
        : prev
    );
  };

  const openMyReservations = () => setActiveView({ type: "my-reservations" });
  const openMyOrders = () => setActiveView({ type: "my-orders" });
  const openScan = () => setActiveView({ type: "scan" });
  const openWeather = () => central && setActiveView({ type: "weather", restaurant: central }); // Weather feature

  // Chef's Table is the only restaurant with seats
  const central = restaurants.find((r) => r.isCentral);
  const reserveSeat = () => central && setReservingRestaurant(central);

  // Jump to the right page when a notification is clicked
  const openNotification = (n) => (n.type.startsWith("order") ? openMyOrders() : openMyReservations());

  const viewTitle = (v) => {
    if (v.type === "my-reservations") return "My Reservations";
    if (v.type === "my-orders") return "My Orders";
    if (v.type === "scan") return "Scan QR";
    if (v.type === "weather") return "Rooftop Weather";
    return v.restaurant.name;
  };

  // Sub-pages: Menu, My Reservations, Owner Reservations & Tables
  if (activeView) {
    return (
      <div className="min-h-screen bg-stone-50 text-stone-900">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-6 py-3 shadow-sm">
          <div className="flex items-center gap-4">
            <BrandLogo src={logoSrc} alt={BRAND.name} className="h-10 w-auto max-w-[200px] object-contain" />
            <button
              onClick={() => {
                if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
                setActiveView(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
            >
              Home
            </button>
            <span className="text-lg font-semibold text-stone-900">{viewTitle(activeView)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeView.type === "menu" && (
              <>
                {activeView.mode === "customer" && (
                  <>
                    <button
                      onClick={reserveSeat}
                      className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-pine-dark"
                    >
                      Reserve a Seat
                    </button>
                    <button
                      onClick={openMyReservations}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
                    >
                      My Reservations
                    </button>
                    <button
                      onClick={openMyOrders}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
                    >
                      My Orders
                    </button>
                  </>
                )}
                {activeView.mode === "owner" && (
                  <button
                    onClick={() =>
                      setActiveView({
                        type: "owner-orders",
                        restaurant: activeView.restaurant,
                      })
                    }
                    className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
                  >
                    Orders
                  </button>
                )}
                <button
                  onClick={() => setActiveView({ ...activeView, mode: "customer" })}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition ${
                    activeView.mode === "customer"
                      ? "bg-emerald-800 text-white shadow-sm"
                      : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  Customer View
                </button>
                <button
                  onClick={() => setActiveView({ ...activeView, mode: "owner" })}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition ${
                    activeView.mode === "owner"
                      ? "bg-emerald-800 text-white shadow-sm"
                      : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  Owner View
                </button>
              </>
            )}

            {activeView.type === "owner-orders" && (
              <button
                onClick={() =>
                  setActiveView({
                    type: "menu",
                    restaurant: activeView.restaurant,
                    mode: "owner",
                  })
                }
                className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
              >
                Manage Menu
              </button>
            )}

            {(activeView.type === "owner-reservations" || activeView.type === "owner-orders") && (
              <button
                onClick={openScan}
                className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-pine-dark"
              >
                Scan QR
              </button>
            )}

            <NotificationBell onOpenItem={openNotification} />
          </div>
        </header>

        <main className="p-4 md:p-8">
          {activeView.type === "menu" &&
            (activeView.mode === "customer" ? (
              <CustomerMenuPage restaurantId={activeView.restaurant._id} onViewMyOrders={openMyOrders} />
            ) : (
              <OwnerMenuPage restaurantId={activeView.restaurant._id} />
            ))}
          {activeView.type === "my-reservations" && <CustomerReservationsPage />}
          {activeView.type === "my-orders" && <CustomerOrdersPage />}
          {activeView.type === "owner-orders" && <OwnerOrdersPage restaurant={activeView.restaurant} />}
          {activeView.type === "scan" && <ScanPage />}
          {activeView.type === "weather" && <WeatherPage restaurant={activeView.restaurant} onReserve={reserveSeat} />}
          {activeView.type === "owner-reservations" && (
            <OwnerReservationsPage
              restaurant={activeView.restaurant}
              onRestaurantUpdated={handleRestaurantUpdated}
            />
          )}
        </main>

        {reservingRestaurant && (
          <TableReservationModal
            restaurant={reservingRestaurant}
            onClose={() => setReservingRestaurant(null)}
            onViewMyReservations={openMyReservations}
          />
        )}
      </div>
    );
  }

  const showCustomerNav = modeFilter === "all" || modeFilter === "customer";
  const showOwnerNav = modeFilter === "all" || modeFilter === "owner";

  // Default restaurant dashboard
  return (
    <div className="page">
      <header className="top">
        <div>
          <h1 className="brand">
            <BrandLogo src={logoSrc} alt={BRAND.name} className="brand-logo" />
          </h1>
        </div>

        <div className="top-actions">
          <div className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5 text-xs font-semibold">
            {[
              { id: "all", label: "All" },
              { id: "customer", label: "Customer Mode" },
              { id: "owner", label: "Owner Mode" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeFilter(m.id)}
                className={`rounded-md px-2.5 py-1.5 transition ${
                  modeFilter === m.id
                    ? "bg-pine text-white"
                    : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {showCustomerNav && (
            <>
              <button className="btn" onClick={openMyReservations}>
                My Reservations
              </button>
              <button className="btn" onClick={openMyOrders}>
                My Orders
              </button>
              <button className="btn" onClick={openWeather}>
                🌤️ Weather
              </button>
              <NotificationBell onOpenItem={openNotification} />
            </>
          )}

          {showOwnerNav && (
            <>
              <button className="btn" onClick={openScan}>
                Scan QR
              </button>
              <button className="btn primary" onClick={() => setEditing({})}>
                Add restaurant
              </button>
            </>
          )}
        </div>
      </header>

      <section className="hero" style={{ backgroundImage: `url(${heroSrc})` }}>
        <div className="hero-actions">
          {showOwnerNav && <BrandingControls branding={branding} onChange={setBranding} />}
        </div>
      </section>

      {error && (
        <p className="banner" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="muted">Loading restaurants…</p>
      ) : restaurants.length === 0 ? (
        <div className="empty">
          <h2>Nothing here yet</h2>
          <p>Chef&apos;s Table is created automatically when the server starts. Is the server running?</p>
        </div>
      ) : (
        <main className="grid">
          {restaurants.map((r) => (
            <RestaurantCard
              key={r._id}
              restaurant={r}
              mode={modeFilter}
              onEdit={() => setEditing(r)}
              onDelete={() => handleDelete(r._id)}
              onViewMenu={(res) => setActiveView({ type: "menu", restaurant: res, mode: "customer" })}
              onManageMenu={(res) => setActiveView({ type: "menu", restaurant: res, mode: "owner" })}
              onReserveTable={(res) => setReservingRestaurant(res)}
              onManageReservations={(res) =>
                setActiveView({ type: "owner-reservations", restaurant: res })
              }
              onManageOrders={(res) => setActiveView({ type: "owner-orders", restaurant: res })}
            />
          ))}
        </main>
      )}

      {editing && (
        <RestaurantForm initial={editing} onSave={handleSave} onClose={() => setEditing(null)} />
      )}

      {reservingRestaurant && (
        <TableReservationModal
          restaurant={reservingRestaurant}
          onClose={() => setReservingRestaurant(null)}
          onViewMyReservations={openMyReservations}
        />
      )}
    </div>
  );
}

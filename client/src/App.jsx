import { useEffect, useState } from "react";
import * as api from "./api";
import RestaurantCard from "./components/RestaurantCard.jsx";
import RestaurantForm from "./components/RestaurantForm.jsx";
import TableReservationModal from "./components/TableReservationModal.jsx";
import CartDrawer from "./components/CartDrawer.jsx";
import OrderModal from "./components/OrderModal.jsx";
import CustomerMenuPage from "./pages/CustomerMenuPage.jsx";
import OwnerMenuPage from "./pages/OwnerMenuPage.jsx";
import CustomerReservationsPage from "./pages/CustomerReservationsPage.jsx";
import RewardsPage from "./rewards/RewardsPage.jsx";
import OwnerReservationsPage from "./pages/OwnerReservationsPage.jsx";
import CustomerOrdersPage from "./pages/CustomerOrdersPage.jsx";
import CustomerAddressesPage from "./pages/CustomerAddressesPage.jsx"; // Delivery Address & Coordinates feature
import OwnerOrdersPage from "./pages/OwnerOrdersPage.jsx";
import ScanPage from "./pages/ScanPage.jsx";
import WeatherPage from "./weather/WeatherPage.jsx"; // Weather feature
import NotificationBell from "./components/NotificationBell.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import OwnerSetupPage from "./pages/OwnerSetupPage.jsx";
import HypeBoardPage from "./pages/HypeBoardPage.jsx";
import { BRAND } from "./constants";
import { authMe } from "./api/reservationApi";
import { AUTH_EVENT, clearAuthSession, loadAuthSession } from "./utils/authStorage";
import {
  CART_EVENT,
  clearCart,
  getCartCount,
  loadCart,
  setCartItemInstructions,
  setCartItemQuantity,
  upsertCartItem,
} from "./utils/cartStorage";

export default function App() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new, {...} = edit
  const [authSession, setAuthSession] = useState(() => loadAuthSession());

  // Active sub-page views:
  // null -> dashboard
  // { type: 'menu', restaurant, mode: 'customer' | 'owner' }
  // { type: 'my-reservations' } | { type: 'my-orders' } | { type: 'my-addresses' }
  // { type: 'owner-reservations' }              (global Chef's Chair tables & reservations)
  // { type: 'owner-orders', restaurant }        (partner restaurant orders)
  // { type: 'scan' }                            (staff QR scanner)
  // { type: 'weather', restaurant }             (rooftop weather deck)
  const [activeView, setActiveView] = useState(() =>
    window.location.hash === "#scan" ? { type: "scan" } : null
  );
  const [reserveModalOpen, setReserveModalOpen] = useState(false);
  const [cart, setCart] = useState(() => loadCart());
  const [cartOpen, setCartOpen] = useState(false);
  const [globalCheckoutOpen, setGlobalCheckoutOpen] = useState(false);
  const [checkoutRewards, setCheckoutRewards] = useState(null);
  const [calendarBanner, setCalendarBanner] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const cal = params.get("calendar");
    if (!cal) return "";
    params.delete("calendar");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`
    );
    return cal === "connected"
      ? "Google Calendar connected! Confirmed scheduled and recurring deliveries will sync automatically."
      : "Google Calendar connection was cancelled. Manual Add-to-Calendar links remain available.";
  });


  useEffect(() => {
    api
      .getRestaurants()
      .then(setRestaurants)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const syncAuth = (e) => setAuthSession(e.detail || loadAuthSession());
    window.addEventListener(AUTH_EVENT, syncAuth);
    return () => window.removeEventListener(AUTH_EVENT, syncAuth);
  }, []);

  useEffect(() => {
    const current = loadAuthSession();
    if (!current.token) return;
    authMe()
      .then((res) => {
        if (res?.user) setAuthSession((prev) => ({ ...prev, user: res.user }));
      })
      .catch(() => {
        clearAuthSession();
        setAuthSession({ token: "", user: null });
      });
  }, []);

  useEffect(() => {
    const syncCart = (e) => setCart(e.detail || loadCart());
    window.addEventListener(CART_EVENT, syncCart);
    return () => window.removeEventListener(CART_EVENT, syncCart);
  }, []);

  const cartCount = getCartCount(cart);
  const currentUser = authSession?.user || null;
  const userRole = currentUser?.role || null;
  const isCustomer = userRole === "customer";
  const isOwner = userRole === "owner";
  const isAdmin = userRole === "admin";
  const isStaff = isOwner || isAdmin; // admin has every owner power, plus Chef's Table
  const roleLabel = isAdmin ? "Admin" : isOwner ? "Owner" : "Customer";

  // Admin manages everything; an owner manages only their own restaurant (never Chef's Table)
  const canManage = (r) => {
    if (isAdmin) return true;
    if (!isOwner || r.isCentral) return false;
    if (r.owner) return String(r.owner) === String(currentUser?.id);
    return Boolean(r.ownerEmail && currentUser?.email && r.ownerEmail.toLowerCase() === currentUser.email.toLowerCase());
  };

  const handleLogout = () => {
    clearAuthSession();
    setAuthSession({ token: "", user: null });
    setActiveView(null);
    setReserveModalOpen(false);
    setCartOpen(false);
    setGlobalCheckoutOpen(false);
  };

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

  // Central restaurant record (if bootstrapped) used by Weather / Waitlist lookups
  const central = restaurants.find((r) => r.isCentral) || restaurants[0] || null;

  const openMyReservations = () => setActiveView({ type: "my-reservations" });
  const openOwnerReservations = () => setActiveView({ type: "owner-reservations" });
  const openReserveModal = () => setReserveModalOpen(true);
  const openMyOrders = () => setActiveView({ type: "my-orders" });
  const openMyAddresses = () => setActiveView({ type: "my-addresses" });
  const openHype = () => setActiveView({ type: "hype" });
  const openScan = () => setActiveView({ type: "scan" });
  const openWeather = () => central && setActiveView({ type: "weather", restaurant: central });

  const openNotification = (n) =>
    n.type?.startsWith("order") ? openMyOrders() : openMyReservations();

  const viewTitle = (v) => {
    if (v.type === "my-reservations") return "Chef's Chair · My Reservations";
    if (v.type === "owner-reservations") return "Chef's Chair · Tables & Reservations";
    if (v.type === "my-orders") return "My Orders";
    if (v.type === "my-addresses") return "My Delivery Addresses";
    if (v.type === "hype") return "Hype Board";
    if (v.type === "rewards") return "Rewards & Discounts";
    if (v.type === "scan") return "Scan QR";
    if (v.type === "weather") return "Rooftop Weather";
    return v.restaurant.name;
  };

  if (!currentUser || !authSession?.token) {
    return (
      <AuthPage
        restaurants={restaurants}
        onAuthenticated={(session) => {
          setAuthSession(session);
          setActiveView(window.location.hash === "#scan" && ["owner", "admin"].includes(session.user?.role) ? { type: "scan" } : null);
          api.getRestaurants().then(setRestaurants).catch(() => {});
        }}
      />
    );
  }

  // A restaurant owner must choose (or create) their restaurant before using the app
  if (isOwner && !currentUser.restaurantId) {
    return (
      <OwnerSetupPage
        restaurants={restaurants}
        user={currentUser}
        onLogout={handleLogout}
        onDone={(session) => {
          setAuthSession(session);
          api.getRestaurants().then(setRestaurants).catch(() => {});
        }}
      />
    );
  }

  // Sub-pages: strictly scoped to customer OR owner based on signed-in role
  if (activeView) {
    return (
      <div className="min-h-screen bg-stone-50 text-stone-900">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-6 py-3 shadow-sm">
          <div className="flex items-center gap-4">
            <img src={BRAND.logo} alt={BRAND.name} className="h-10 w-auto max-w-[200px] object-contain" />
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
            {activeView.type === "my-reservations" && (
              <button
                onClick={openReserveModal}
                className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-pine-dark"
              >
                Reserve a Table
              </button>
            )}

            {activeView.type === "menu" && (
              <>
                {isCustomer && (
                  <>
                    <button
                      onClick={openHype}
                      className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-amber-600"
                    >
                      Hype Board
                    </button>
                    <button
                      onClick={openReserveModal}
                      className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-white shadow-sm transition hover:bg-pine-dark"
                    >
                      Reserve a Table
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
                    <button
                      onClick={openMyAddresses}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
                    >
                      My Addresses
                    </button>
                    <button
                      onClick={() => setCartOpen(true)}
                      className="rounded-md border border-pine bg-pine-soft px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-pine-dark transition hover:bg-pine hover:text-white"
                    >
                      Cart ({cartCount})
                    </button>
                  </>
                )}
                {isStaff && (
                  <>
                    {isAdmin && (
                      <button
                        onClick={openOwnerReservations}
                        className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-stone-700 transition hover:bg-stone-100"
                      >
                        Manage Tables & Reservations
                      </button>
                    )}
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
                  </>
                )}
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

            {["my-reservations", "my-orders", "my-addresses", "weather", "hype", "rewards"].includes(activeView.type) && isCustomer && (
              <>
                <button
                  onClick={openHype}
                  className={`rounded-md border px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition ${
                    activeView.type === "hype"
                      ? "border-amber-400 bg-amber-100 text-amber-900"
                      : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  Hype Board
                </button>
                <button
                  onClick={() => setCartOpen(true)}
                  className="rounded-md border border-pine bg-pine-soft px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-pine-dark transition hover:bg-pine hover:text-white"
                >
                  Cart ({cartCount})
                </button>
              </>
            )}

            <NotificationBell onOpenItem={openNotification} />

            <span className="rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">
              {currentUser.name} · {roleLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-red-700 transition hover:bg-red-50"
            >
              Logout
            </button>
          </div>
        </header>

        <main className="p-4 md:p-8">
          {activeView.type === "menu" &&
            (isCustomer ? (
              <CustomerMenuPage restaurantId={activeView.restaurant._id} onViewMyOrders={openMyOrders} />
            ) : (
              <OwnerMenuPage restaurantId={activeView.restaurant._id} />
            ))}
          {activeView.type === "my-reservations" && (
            <CustomerReservationsPage
              onOpenReserveModal={openReserveModal}
              weatherRestaurantId={central?._id || null}
            />
          )}
          {activeView.type === "owner-reservations" && isAdmin && (
            <OwnerReservationsPage weatherRestaurantId={central?._id || null} />
          )}
          {activeView.type === "my-orders" && <CustomerOrdersPage />}
          {activeView.type === "my-addresses" && <CustomerAddressesPage />}
          {activeView.type === "rewards" && (
            <RewardsPage restaurants={restaurants} userRole={userRole} />
          )}
          {activeView.type === "owner-orders" && <OwnerOrdersPage restaurant={activeView.restaurant} />}
          {activeView.type === "scan" && <ScanPage />}
          {activeView.type === "weather" && (
            <WeatherPage restaurant={activeView.restaurant} onReserve={openReserveModal} />
          )}
          {activeView.type === "hype" && (
            <HypeBoardPage
              onOpenRestaurantMenu={(resId) => {
                const target = restaurants.find((r) => String(r._id) === String(resId));
                if (target) setActiveView({ type: "menu", restaurant: target, mode: "customer" });
              }}
            />
          )}
        </main>

        {reserveModalOpen && (
          <TableReservationModal
            weatherRestaurantId={central?._id || null}
            onClose={() => setReserveModalOpen(false)}
            onViewMyReservations={openMyReservations}
          />
        )}

        {cartOpen && (
          <CartDrawer
            cart={cart}
            onClose={() => setCartOpen(false)}
            onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
            onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
            onClearCart={() => setCart(clearCart())}
            onOpenRestaurantMenu={(resId) => {
              const target = restaurants.find((r) => String(r._id) === String(resId));
              setCartOpen(false);
              if (target) setActiveView({ type: "menu", restaurant: target, mode: "customer" });
            }}
            onCheckout={(appliedRewards) => {
              setCartOpen(false);
              setCheckoutRewards(appliedRewards || null);
              setGlobalCheckoutOpen(true);
            }}
          />
        )}

        {globalCheckoutOpen && cart.restaurantId && (
          <OrderModal
            restaurantId={cart.restaurantId}
            restaurantName={cart.restaurantName}
            cart={cart.items}
            initialRewards={checkoutRewards}
            onChangeQty={(dishId, delta) => {
              const dish = cart.items.find((i) => String(i.dish._id) === String(dishId))?.dish;
              if (dish) setCart(upsertCartItem(cart, { restaurantId: cart.restaurantId, restaurantName: cart.restaurantName, dish, delta }));
            }}
            onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
            onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
            onClearCart={() => setCart(clearCart())}
            onClose={() => setGlobalCheckoutOpen(false)}
            onPlaced={() => setCart(clearCart())}
            onViewOrders={openMyOrders}
          />
        )}
      </div>
    );
  }

  const showCustomerNav = isCustomer;
  const showOwnerNav = isStaff;

  // Default restaurant dashboard
  return (
    <div className="page">
      <section className="hero" style={{ backgroundImage: `url(${BRAND.hero})` }}>
      <header className="top">
        <div>
          <h1 className="brand">
            <img src={BRAND.logo} alt={BRAND.name} className="brand-logo" />
          </h1>
        </div>

        <div className="top-actions">
          {showCustomerNav && (
            <>
              <button
                type="button"
                className="rounded-lg bg-pine px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-pine-dark"
                onClick={openReserveModal}
              >
                Reserve a Table
              </button>
              <button
                type="button"
                className="rounded-lg bg-amber-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-600"
                onClick={openHype}
              >
                Hype Board
              </button>
              <button className="btn" onClick={openMyReservations}>
                My Reservations
              </button>
              <button className="btn" onClick={() => setActiveView({ type: "rewards" })}>
                Rewards
              </button>
              <button className="btn" onClick={openMyOrders}>
                My Orders
              </button>
              <button className="btn" onClick={openMyAddresses}>
                My Addresses
              </button>
              <button className="btn" onClick={() => setCartOpen(true)}>
                Cart ({cartCount})
              </button>
              {central && (
                <button className="btn" onClick={openWeather}>
                  🌤️ Weather
                </button>
              )}
              <NotificationBell onOpenItem={openNotification} />
            </>
          )}

          {showOwnerNav && (
            <>
              {isAdmin && (
                <button className="btn" onClick={openOwnerReservations}>
                  Manage Tables & Reservations
                </button>
              )}
              <button className="btn" onClick={() => setActiveView({ type: "rewards" })}>
                Rewards &amp; Discounts
              </button>
              <button className="btn" onClick={openScan}>
                Scan QR
              </button>
              <button className="btn primary" onClick={() => setEditing({})}>
                Add restaurant
              </button>
            </>
          )}

          <span className="rounded-full border border-stone-300 bg-white/95 px-3 py-1.5 text-xs font-semibold text-stone-800">
            {currentUser.name} · {roleLabel}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            Logout
          </button>
        </div>
      </header>
      </section>

      {calendarBanner && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          <span>{calendarBanner}</span>
          <button
            type="button"
            onClick={() => setCalendarBanner("")}
            className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <p className="banner" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="muted">Loading restaurants…</p>
      ) : restaurants.length === 0 ? (
        <div className="empty">
          <h2>No restaurants yet</h2>
          <p>Add your first restaurant to get started.</p>
          {showOwnerNav && (
            <button className="btn primary" onClick={() => setEditing({})}>
              Add restaurant
            </button>
          )}
        </div>
      ) : (
        <main className="grid">
          {restaurants.map((r) => (
            <RestaurantCard
              key={r._id}
              restaurant={r}
              mode={isCustomer ? "customer" : canManage(r) ? "owner" : "readonly"}
              onEdit={() => setEditing(r)}
              onDelete={() => handleDelete(r._id)}
              onViewMenu={(res) => setActiveView({ type: "menu", restaurant: res, mode: "customer" })}
              onManageMenu={(res) => setActiveView({ type: "menu", restaurant: res, mode: "owner" })}
              onManageOrders={(res) => setActiveView({ type: "owner-orders", restaurant: res })}
            />
          ))}
        </main>
      )}

      {editing && (
        <RestaurantForm initial={editing} onSave={handleSave} onClose={() => setEditing(null)} />
      )}

      {reserveModalOpen && (
        <TableReservationModal
          weatherRestaurantId={central?._id || null}
          onClose={() => setReserveModalOpen(false)}
          onViewMyReservations={openMyReservations}
        />
      )}

      {cartOpen && (
        <CartDrawer
          cart={cart}
          onClose={() => setCartOpen(false)}
          onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
          onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
          onClearCart={() => setCart(clearCart())}
          onOpenRestaurantMenu={(resId) => {
            const target = restaurants.find((r) => String(r._id) === String(resId));
            setCartOpen(false);
            if (target) setActiveView({ type: "menu", restaurant: target, mode: "customer" });
          }}
          onCheckout={(appliedRewards) => {
            setCartOpen(false);
            setCheckoutRewards(appliedRewards || null);
            setGlobalCheckoutOpen(true);
          }}
        />
      )}

      {globalCheckoutOpen && cart.restaurantId && (
        <OrderModal
          restaurantId={cart.restaurantId}
          restaurantName={cart.restaurantName}
          cart={cart.items}
          initialRewards={checkoutRewards}
          onChangeQty={(dishId, delta) => {
            const dish = cart.items.find((i) => String(i.dish._id) === String(dishId))?.dish;
            if (dish) setCart(upsertCartItem(cart, { restaurantId: cart.restaurantId, restaurantName: cart.restaurantName, dish, delta }));
          }}
          onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
          onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
          onClearCart={() => setCart(clearCart())}
          onClose={() => setGlobalCheckoutOpen(false)}
          onPlaced={() => setCart(clearCart())}
          onViewOrders={openMyOrders}
        />
      )}
    </div>
  );
}

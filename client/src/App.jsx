import { useEffect, useState } from "react";
import * as api from "./api";
import RestaurantCard from "./components/RestaurantCard.jsx";
import RestaurantForm from "./components/RestaurantForm.jsx";
import CustomerMenuPage from "./pages/CustomerMenuPage.jsx";
import OwnerMenuPage from "./pages/OwnerMenuPage.jsx";

export default function App() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new, {...} = edit
  const [viewingMenu, setViewingMenu] = useState(null); // { restaurant, mode: 'customer' | 'owner' }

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

  // If a menu is selected, render the Menu view (Customer or Owner mode)
  if (viewingMenu) {
    return (
      <div className="min-h-screen bg-stone-50">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3 shadow-sm">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setViewingMenu(null)}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50 transition"
            >
              ← Back to Restaurants
            </button>
            <span className="font-semibold text-stone-900 text-lg">{viewingMenu.restaurant.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setViewingMenu({ ...viewingMenu, mode: 'customer' })}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition ${
                viewingMenu.mode === 'customer'
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              Customer View
            </button>
            <button
              onClick={() => setViewingMenu({ ...viewingMenu, mode: 'owner' })}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition ${
                viewingMenu.mode === 'owner'
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
            >
              Owner View
            </button>
          </div>
        </header>

        <main className="p-4 md:p-8">
          {viewingMenu.mode === 'customer' ? (
            <CustomerMenuPage restaurantId={viewingMenu.restaurant._id} />
          ) : (
            <OwnerMenuPage restaurantId={viewingMenu.restaurant._id} />
          )}
        </main>
      </div>
    );
  }

  // Otherwise, render the default restaurant management dashboard
  return (
    <div className="page">
      <header className="top">
        <div>
          <h1>Chef's Chair</h1>
          <p className="tagline">Every restaurant you manage, in one place.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}>
          Add restaurant
        </button>
      </header>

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
          <button className="btn primary" onClick={() => setEditing({})}>
            Add restaurant
          </button>
        </div>
      ) : (
        <main className="grid">
          {restaurants.map((r) => (
            <RestaurantCard
              key={r._id}
              restaurant={r}
              onEdit={() => setEditing(r)}
              onDelete={() => handleDelete(r._id)}
              onViewMenu={(res) => setViewingMenu({ restaurant: res, mode: 'customer' })}
              onManageMenu={(res) => setViewingMenu({ restaurant: res, mode: 'owner' })}
            />
          ))}
        </main>
      )}

      {editing && <RestaurantForm initial={editing} onSave={handleSave} onClose={() => setEditing(null)} />}
    </div>
  );
}

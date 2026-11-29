import { useEffect, useState } from "react";
import * as api from "./api";
import RestaurantCard from "./components/RestaurantCard.jsx";
import RestaurantForm from "./components/RestaurantForm.jsx";

export default function App() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null = closed, {} = new, {...} = edit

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
            <RestaurantCard key={r._id} restaurant={r} onEdit={() => setEditing(r)} onDelete={() => handleDelete(r._id)} />
          ))}
        </main>
      )}

      {editing && <RestaurantForm initial={editing} onSave={handleSave} onClose={() => setEditing(null)} />}
    </div>
  );
}

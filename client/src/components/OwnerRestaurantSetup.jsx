import { useEffect, useState } from 'react';

// "Choose your restaurant": pick one that has no owner yet, or create a new one.
// Calls onChange(payload | null) every time: payload is ready for the API ({ restaurantId } or
// { newRestaurant }), or null while the choice is still incomplete.
export default function OwnerRestaurantSetup({ restaurants = [], onChange }) {
  // only partner restaurants that nobody owns yet can be picked
  const available = restaurants.filter((r) => !r.isCentral && !r.owner);
  const [mode, setMode] = useState(available.length > 0 ? 'existing' : 'new'); // 'existing' | 'new'
  const [restaurantId, setRestaurantId] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [cuisineType, setCuisineType] = useState('');

  useEffect(() => {
    if (mode === 'existing') {
      onChange(restaurantId ? { restaurantId } : null);
    } else {
      onChange(
        name.trim() && location.trim()
          ? { newRestaurant: { name: name.trim(), location: location.trim(), cuisineType: cuisineType.trim() } }
          : null
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, restaurantId, name, location, cuisineType]);

  return (
    <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-stone-600">Your Restaurant (required)</p>
      <p className="text-xs text-stone-500">
        You can only manage your own restaurant. Select one that has no owner yet, or create a new one.
      </p>
      <select
        value={mode}
        onChange={(e) => setMode(e.target.value)}
        className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
      >
        {available.length > 0 && <option value="existing">Select an existing restaurant</option>}
        <option value="new">Create a new restaurant</option>
      </select>

      {mode === 'existing' ? (
        <select
          value={restaurantId}
          onChange={(e) => setRestaurantId(e.target.value)}
          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
          required
        >
          <option value="">Select restaurant…</option>
          {available.map((r) => (
            <option key={r._id} value={r._id}>
              {r.name} ({r.location})
            </option>
          ))}
        </select>
      ) : (
        <div className="space-y-2">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Restaurant Name" className="input" required />
          <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location / Area" className="input" required />
          <input type="text" value={cuisineType} onChange={(e) => setCuisineType(e.target.value)} placeholder="Cuisine type (optional)" className="input" />
        </div>
      )}
    </div>
  );
}

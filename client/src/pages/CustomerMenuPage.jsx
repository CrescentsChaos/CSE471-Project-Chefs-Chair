import { useEffect, useMemo, useState } from 'react';
import { menuApi } from '../api/menuApi';
import { DIETARY_TAGS } from '../constants';
import DishCard from '../components/DishCard';

// Customer screen: the public menu of one restaurant, grouped by category.
// The server already hides unavailable dishes, so nothing extra to filter here.
// Props: restaurantId, onAddToCart (optional - the Cart module will pass this later)
export default function CustomerMenuPage({ restaurantId, onAddToCart }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState([]);

  useEffect(() => {
    setMenu(null);
    setError('');
    menuApi.getPublicMenu(restaurantId).then(setMenu).catch((e) => setError(e.message));
  }, [restaurantId]);

  const toggleTag = (tag) => setActiveTags((t) => (t.includes(tag) ? t.filter((x) => x !== tag) : [...t, tag]));

  // Apply search + dietary filters, then drop categories that end up empty
  const visibleCategories = useMemo(() => {
    if (!menu) return [];
    const q = search.trim().toLowerCase();
    return menu.categories
      .map((cat) => ({
        ...cat,
        dishes: cat.dishes.filter(
          (d) =>
            (!q || d.name.toLowerCase().includes(q)) &&
            activeTags.every((t) => d.dietaryTags.includes(t))
        ),
      }))
      .filter((cat) => cat.dishes.length > 0);
  }, [menu, search, activeTags]);

  if (error) return <p role="alert" className="rounded-md bg-red-50 p-3 text-red-700">{error}</p>;
  if (!menu) return <p>Loading menu…</p>;

  return (
    <div>
      <h1 className="font-display text-3xl">{menu.restaurant.name}</h1>

      <div className="mt-5 space-y-3">
        <input className="input max-w-sm" placeholder="Search dishes" value={search}
               onChange={(e) => setSearch(e.target.value)} aria-label="Search dishes" />
        <div className="flex flex-wrap gap-2">
          {DIETARY_TAGS.map((tag) => (
            <button key={tag} type="button" aria-pressed={activeTags.includes(tag)} onClick={() => toggleTag(tag)}
              className={`rounded-full border px-3 py-1 text-sm ${activeTags.includes(tag) ? 'border-pine bg-pine text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`}>
              {tag}
            </button>
          ))}
        </div>
      </div>

      {visibleCategories.length === 0 && (
        <p className="mt-8 text-stone-600">
          {menu.categories.length === 0 ? 'This restaurant has no dishes available right now.' : 'No dishes match your search or filters.'}
        </p>
      )}

      {visibleCategories.map((cat) => (
        <section key={cat._id} className="mt-8">
          <h2 className="border-b border-stone-300 pb-2 font-display text-2xl">{cat.name}</h2>
          {cat.description && <p className="mt-1 text-sm text-stone-600">{cat.description}</p>}
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {cat.dishes.map((dish) => (
              <DishCard key={dish._id} dish={dish} mode="customer" onAddToCart={onAddToCart} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

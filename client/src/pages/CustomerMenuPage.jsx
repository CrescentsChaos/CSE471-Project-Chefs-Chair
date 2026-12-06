import { useEffect, useMemo, useState } from 'react';
import { menuApi } from '../api/menuApi';
import { DIETARY_TAGS } from '../constants';
import { CURRENCY } from '../constants';
import DishCard from '../components/DishCard';
import OrderModal from '../components/OrderModal';

// Customer screen: the public menu of one restaurant, grouped by category.
// The server already hides unavailable dishes, so nothing extra to filter here.
// Props: restaurantId, onViewMyOrders (opens the My Orders page after an order is placed)
export default function CustomerMenuPage({ restaurantId, onViewMyOrders }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState([]);
  const [cart, setCart] = useState({}); // dishId -> { dish, quantity }
  const [ordering, setOrdering] = useState(false);

  const addToCart = (dish) =>
    setCart((c) => ({ ...c, [dish._id]: { dish, quantity: Math.min(20, (c[dish._id]?.quantity || 0) + 1) } }));
  const changeQty = (dishId, delta) =>
    setCart((c) => {
      const item = c[dishId];
      if (!item) return c;
      const quantity = Math.min(20, item.quantity + delta);
      if (quantity <= 0) {
        const { [dishId]: _removed, ...rest } = c;
        return rest;
      }
      return { ...c, [dishId]: { ...item, quantity } };
    });
  const cartItems = Object.values(cart);
  const cartCount = cartItems.reduce((n, i) => n + i.quantity, 0);
  const cartTotal = cartItems.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  useEffect(() => {
    setMenu(null);
    setCart({});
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
              <DishCard key={dish._id} dish={dish} mode="customer" onAddToCart={addToCart} />
            ))}
          </div>
        </section>
      ))}

      {cartCount > 0 && (
        <div className="sticky bottom-4 mt-8 flex items-center justify-between gap-3 rounded-xl bg-pine px-4 py-3 text-white shadow-lg">
          <span className="text-sm font-medium">
            {cartCount} {cartCount === 1 ? 'item' : 'items'} · {CURRENCY}{cartTotal}
          </span>
          <button type="button" onClick={() => setOrdering(true)} className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-pine hover:bg-pine-soft">
            Review order
          </button>
        </div>
      )}

      {ordering && (
        <OrderModal
          restaurantId={restaurantId}
          restaurantName={menu.restaurant.name}
          cart={cartItems}
          onChangeQty={changeQty}
          onClose={() => setOrdering(false)}
          onPlaced={() => setCart({})}
          onViewOrders={() => onViewMyOrders && onViewMyOrders()}
        />
      )}
    </div>
  );
}

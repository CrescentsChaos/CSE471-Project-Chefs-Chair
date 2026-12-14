import { useEffect, useMemo, useState } from 'react';
import { menuApi } from '../api/menuApi';
import { CURRENCY, DIETARY_TAGS } from '../constants';
import DishCard from '../components/DishCard';
import OrderModal from '../components/OrderModal';
import CartDrawer from '../components/CartDrawer';
import ReviewButton from '../reviews/ReviewButton.jsx';
import {
  CART_EVENT,
  clearCart,
  getCartCount,
  getCartSubtotal,
  loadCart,
  saveCart,
  setCartItemInstructions,
  setCartItemQuantity,
  upsertCartItem,
} from '../utils/cartStorage';

// Customer screen: the public menu of one restaurant, grouped by category.
// The server already hides unavailable dishes, so nothing extra to filter here.
// Props: restaurantId, onViewMyOrders (opens the My Orders page after an order is placed)
export default function CustomerMenuPage({ restaurantId, onViewMyOrders }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState([]);
  const [cart, setCart] = useState(() => loadCart());
  const [cartOpen, setCartOpen] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [checkoutRewards, setCheckoutRewards] = useState(null);
  const [pendingSwitchDish, setPendingSwitchDish] = useState(null);

  useEffect(() => {
    const sync = (e) => setCart(e.detail || loadCart());
    window.addEventListener(CART_EVENT, sync);
    return () => window.removeEventListener(CART_EVENT, sync);
  }, []);

  useEffect(() => {
    setMenu(null);
    setError('');
    setPendingSwitchDish(null);
    menuApi.getPublicMenu(restaurantId).then(setMenu).catch((e) => setError(e.message));
  }, [restaurantId]);

  const restaurantName = menu?.restaurant?.name || '';
  const sameRestaurantCart =
    Boolean(cart.restaurantId) && String(cart.restaurantId) === String(restaurantId);
  const activeCartItems = sameRestaurantCart ? cart.items : [];
  const cartCount = getCartCount({ items: activeCartItems });
  const cartTotal = getCartSubtotal({ items: activeCartItems });

  const addToCart = (dish) => {
    const hasOtherRestaurantItems =
      cart.items.length > 0 && cart.restaurantId && String(cart.restaurantId) !== String(restaurantId);
    if (hasOtherRestaurantItems) {
      setPendingSwitchDish(dish);
      return;
    }
    setCart(upsertCartItem(cart, { restaurantId, restaurantName, dish, delta: 1 }));
  };

  const confirmReplaceCart = () => {
    if (!pendingSwitchDish) return;
    const next = saveCart({
      restaurantId,
      restaurantName,
      items: [{ dish: pendingSwitchDish, quantity: 1, specialInstructions: '' }],
    });
    setCart(next);
    setPendingSwitchDish(null);
  };

  const changeQty = (dishId, delta) =>
    setCart(
      upsertCartItem(cart, {
        restaurantId,
        restaurantName,
        dish: cart.items.find((i) => String(i.dish._id) === String(dishId))?.dish || { _id: dishId },
        delta,
      })
    );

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl">{menu.restaurant.name}</h1>
          <ReviewButton restaurantId={restaurantId} owner={false} />
        </div>
        {cartCount > 0 && (
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="rounded-lg border border-pine bg-white px-3.5 py-2 text-sm font-semibold text-pine hover:bg-pine-soft"
          >
            Open Cart ({cartCount} · {CURRENCY}{cartTotal})
          </button>
        )}
      </div>

      {cart.items.length > 0 && !sameRestaurantCart && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <span>
            You currently have {getCartCount(cart)} item(s) in your cart from <strong>{cart.restaurantName}</strong>.
          </span>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            View Existing Cart
          </button>
        </div>
      )}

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
        <div className="sticky bottom-4 mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-pine px-4 py-3 text-white shadow-lg">
          <span className="text-sm font-medium">
            {cartCount} {cartCount === 1 ? 'item' : 'items'} · {CURRENCY}{cartTotal}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="rounded-md border border-white/40 bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20"
            >
              Edit Cart
            </button>
            <button
              type="button"
              onClick={() => setOrdering(true)}
              className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-pine hover:bg-pine-soft"
            >
              Review order
            </button>
          </div>
        </div>
      )}

      {pendingSwitchDish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-stone-900 shadow-2xl">
            <h2 className="font-display text-xl">Replace existing cart?</h2>
            <p className="mt-2 text-sm text-stone-600">
              Your cart currently contains dishes from <strong>{cart.restaurantName}</strong>.
              Adding <strong>{pendingSwitchDish.name}</strong> from <strong>{restaurantName}</strong> will clear the previous cart.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSwitchDish(null)}
                className="rounded-md border border-stone-300 px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Keep existing cart
              </button>
              <button
                type="button"
                onClick={confirmReplaceCart}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                Start new cart
              </button>
            </div>
          </div>
        </div>
      )}

      {cartOpen && (
        <CartDrawer
          cart={cart}
          onClose={() => setCartOpen(false)}
          onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
          onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
          onClearCart={() => setCart(clearCart())}
          onCheckout={(appliedRewards) => {
            setCartOpen(false);
            setCheckoutRewards(appliedRewards || null);
            if (sameRestaurantCart) {
              setOrdering(true);
            }
          }}
        />
      )}

      {ordering && (
        <OrderModal
          restaurantId={restaurantId}
          restaurantName={menu.restaurant.name}
          cart={activeCartItems}
          initialRewards={checkoutRewards}
          onChangeQty={changeQty}
          onSetQuantity={(dishId, qty) => setCart(setCartItemQuantity(cart, dishId, qty))}
          onSetInstructions={(dishId, text) => setCart(setCartItemInstructions(cart, dishId, text))}
          onClearCart={() => setCart(clearCart())}
          onClose={() => setOrdering(false)}
          onPlaced={() => setCart(clearCart())}
          onViewOrders={() => onViewMyOrders && onViewMyOrders()}
        />
      )}
    </div>
  );
}

// Persistent localStorage shopping cart shared across customer menu pages and header drawer.
const CART_KEY = 'ct_shopping_cart_v1';
export const CART_EVENT = 'ct_cart_updated';

const EMPTY_CART = {
  restaurantId: null,
  restaurantName: '',
  items: [], // [{ dish, quantity, specialInstructions }]
};

function emitCartChange(cart) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: cart }));
  }
}

export function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return EMPTY_CART;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return EMPTY_CART;
    return {
      restaurantId: parsed.restaurantId || null,
      restaurantName: parsed.restaurantName || '',
      items: parsed.items
        .filter((entry) => entry && entry.dish && entry.dish._id && Number(entry.quantity) >= 1)
        .map((entry) => ({
          dish: entry.dish,
          quantity: Math.min(20, Math.max(1, Math.floor(Number(entry.quantity)))),
          specialInstructions: typeof entry.specialInstructions === 'string' ? entry.specialInstructions : '',
        })),
    };
  } catch {
    return EMPTY_CART;
  }
}

export function saveCart(nextCart) {
  const normalized =
    !nextCart || !nextCart.items || nextCart.items.length === 0
      ? EMPTY_CART
      : {
          restaurantId: nextCart.restaurantId,
          restaurantName: nextCart.restaurantName || '',
          items: nextCart.items.filter((i) => i && i.dish && i.quantity >= 1),
        };
  try {
    if (normalized.items.length === 0) {
      localStorage.removeItem(CART_KEY);
    } else {
      localStorage.setItem(CART_KEY, JSON.stringify(normalized));
    }
  } catch {
    /* ignore storage quota/privacy errors */
  }
  emitCartChange(normalized);
  return normalized;
}

export function clearCart() {
  return saveCart(EMPTY_CART);
}

export function upsertCartItem(cart, { restaurantId, restaurantName, dish, delta = 1 }) {
  const sameRestaurant = !cart.restaurantId || String(cart.restaurantId) === String(restaurantId);
  const baseItems = sameRestaurant ? [...cart.items] : [];
  const idx = baseItems.findIndex((i) => String(i.dish._id) === String(dish._id));

  if (idx === -1) {
    if (delta > 0) {
      baseItems.push({ dish, quantity: Math.min(20, delta), specialInstructions: '' });
    }
  } else {
    const nextQty = baseItems[idx].quantity + delta;
    if (nextQty <= 0) {
      baseItems.splice(idx, 1);
    } else {
      baseItems[idx] = { ...baseItems[idx], dish, quantity: Math.min(20, nextQty) };
    }
  }

  return saveCart({
    restaurantId: baseItems.length > 0 ? restaurantId : null,
    restaurantName: baseItems.length > 0 ? restaurantName || cart.restaurantName || '' : '',
    items: baseItems,
  });
}

export function setCartItemQuantity(cart, dishId, quantity) {
  const num = Number(quantity);
  const nextItems = Number.isNaN(num) || num <= 0
    ? cart.items.filter((i) => String(i.dish._id) !== String(dishId))
    : cart.items.map((i) =>
        String(i.dish._id) === String(dishId)
          ? { ...i, quantity: Math.min(20, Math.max(1, Math.floor(num))) }
          : i
      );
  return saveCart({ ...cart, items: nextItems });
}

export function setCartItemInstructions(cart, dishId, specialInstructions) {
  const nextItems = cart.items.map((i) =>
    String(i.dish._id) === String(dishId)
      ? { ...i, specialInstructions: String(specialInstructions || '').slice(0, 200) }
      : i
  );
  return saveCart({ ...cart, items: nextItems });
}

export function getCartCount(cart) {
  return (cart?.items || []).reduce((sum, i) => sum + i.quantity, 0);
}

export function getCartSubtotal(cart) {
  return Math.round(
    (cart?.items || []).reduce((sum, i) => sum + i.dish.price * i.quantity, 0) * 100
  ) / 100;
}

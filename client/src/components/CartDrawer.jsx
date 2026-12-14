import { useState } from 'react';
import { CURRENCY } from '../constants';
import { getCartCount, getCartSubtotal } from '../utils/cartStorage';
import CheckoutRewards from '../rewards/CheckoutRewards.jsx';

// Slide-over / modal shopping cart accessible from both the header and menu pages.
export default function CartDrawer({
  cart,
  onClose,
  onSetQuantity,
  onSetInstructions,
  onClearCart,
  onCheckout,
  onOpenRestaurantMenu,
}) {
  const [rewards, setRewards] = useState({ promoCode: '', usePoints: false });
  const [quote, setQuote] = useState(null);

  const items = cart?.items || [];
  const totalQty = getCartCount(cart);
  const subtotal = getCartSubtotal(cart);
  const totalDiscount = quote ? Math.round((quote.promoDiscount + quote.pointsDiscount) * 100) / 100 : 0;
  const discountedTotal = Math.max(0, Math.round((subtotal - totalDiscount) * 100) / 100);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col bg-white text-stone-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <h2 className="font-display text-xl text-stone-900">Your Cart ({totalQty})</h2>
            {cart?.restaurantName && (
              <p className="text-xs text-stone-500">From {cart.restaurantName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-md px-2.5 py-1 text-lg text-stone-500 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-8 text-center">
              <p className="text-sm font-medium text-stone-700">Your shopping cart is empty.</p>
              <p className="mt-1 text-xs text-stone-500">
                Open any partner restaurant menu to add dishes before checking out.
              </p>
            </div>
          ) : (
            <>
              {items.map((item) => (
                <div
                  key={item.dish._id}
                  className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-stone-900">{item.dish.name}</p>
                      <p className="text-xs text-stone-500">
                        {CURRENCY}
                        {item.dish.price} each · Subtotal{' '}
                        <span className="font-semibold text-stone-800">
                          {CURRENCY}
                          {Math.round(item.dish.price * item.quantity * 100) / 100}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSetQuantity(item.dish._id, 0)}
                      className="rounded px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-stone-600">Qty:</span>
                    <button
                      type="button"
                      onClick={() => onSetQuantity(item.dish._id, item.quantity - 1)}
                      className="h-7 w-7 rounded border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100"
                      aria-label={`Decrease quantity of ${item.dish.name}`}
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={item.quantity}
                      onChange={(e) => onSetQuantity(item.dish._id, e.target.value)}
                      aria-label={`Quantity for ${item.dish.name}`}
                      className="w-14 rounded border border-stone-300 bg-white px-2 py-1 text-center text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => onSetQuantity(item.dish._id, item.quantity + 1)}
                      className="h-7 w-7 rounded border border-stone-300 bg-white text-sm font-bold text-stone-700 hover:bg-stone-100"
                      aria-label={`Increase quantity of ${item.dish.name}`}
                    >
                      +
                    </button>
                  </div>

                  <div>
                    <input
                      type="text"
                      maxLength={200}
                      value={item.specialInstructions || ''}
                      onChange={(e) => onSetInstructions(item.dish._id, e.target.value)}
                      placeholder="Special instructions (e.g. No onions, extra spicy)"
                      className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-pine focus:outline-none"
                    />
                  </div>
                </div>
              ))}

              {cart?.restaurantId && (
                <CheckoutRewards
                  restaurantId={cart.restaurantId}
                  subtotal={subtotal}
                  items={items}
                  value={rewards}
                  onChange={setRewards}
                  onQuote={setQuote}
                />
              )}
            </>
          )}
        </div>

        {items.length > 0 && (
          <div className="space-y-3 border-t border-stone-200 bg-stone-50 px-5 py-4">
            <div className="space-y-1 text-sm">
              <div className="flex items-center justify-between text-stone-600">
                <span>Items subtotal</span>
                <span>
                  {CURRENCY}
                  {subtotal}
                </span>
              </div>
              {totalDiscount > 0 && (
                <div className="flex items-center justify-between font-medium text-emerald-700">
                  <span>Discounts &amp; Rewards</span>
                  <span>
                    −{CURRENCY}
                    {totalDiscount}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-stone-800">Estimated total</span>
                <span className="text-lg font-bold text-stone-900">
                  {CURRENCY}
                  {discountedTotal}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onClearCart}
                className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                Clear Cart
              </button>
              {onOpenRestaurantMenu && cart?.restaurantId && (
                <button
                  type="button"
                  onClick={() => onOpenRestaurantMenu(cart.restaurantId)}
                  className="rounded-md border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Add More Items
                </button>
              )}
              <button
                type="button"
                onClick={() => onCheckout(rewards)}
                className="flex-1 rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                Checkout ({CURRENCY}
                {discountedTotal})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

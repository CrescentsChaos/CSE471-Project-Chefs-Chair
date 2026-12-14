import { useEffect, useState } from "react";
import { CURRENCY } from "../constants";
import { call } from "./api";

export default function CheckoutRewards({
  restaurantId,
  subtotal,
  items = [],
  deliveryFee = 0,
  value,
  onChange,
  onQuote,
}) {
  const [code, setCode] = useState(value?.promoCode || "");
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setCode(value?.promoCode || "");
  }, [value?.promoCode]);

  useEffect(() => {
    if (!subtotal || !restaurantId) {
      setQuote(null);
      if (onQuote) onQuote(null);
      return;
    }
    call("/rewards/quote", "POST", {
      restaurantId,
      subtotal,
      items: items.map((i) => ({
        dish: i.dish?._id || i.dish || i.dishId,
        price: Number(i.dish?.price ?? i.price ?? 0),
        quantity: Number(i.quantity || 1),
      })),
      ...value,
    })
      .then((q) => {
        setQuote(q);
        setError("");
        if (onQuote) onQuote(q);
      })
      .catch((e) => {
        setQuote(null);
        setError(e.message);
        if (onQuote) onQuote(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, subtotal, items, value]);

  const finalTotal = quote
    ? Math.max(0, Math.round((quote.total + deliveryFee) * 100) / 100)
    : Math.round((subtotal + deliveryFee) * 100) / 100;

  return (
    <div className="space-y-2.5 rounded-xl border border-dashed border-saffron bg-saffron-soft/60 p-3.5 text-sm">
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs uppercase focus:border-pine focus:outline-none"
          placeholder="Promo code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button
          type="button"
          className="rounded-lg bg-pine px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-pine-dark"
          onClick={() => onChange({ ...value, promoCode: code.trim().toUpperCase() })}
        >
          Apply
        </button>
        {value?.promoCode && (
          <button
            type="button"
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
            onClick={() => {
              setCode("");
              onChange({ ...value, promoCode: "" });
            }}
          >
            Clear
          </button>
        )}
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
        <input
          type="checkbox"
          className="accent-pine"
          checked={!!value?.usePoints}
          onChange={(e) => onChange({ ...value, usePoints: e.target.checked })}
        />
        Redeem my reward points
      </label>

      {error && <p className="text-xs font-medium text-red-700">{error}</p>}

      {quote && (
        <div className="space-y-1 border-t border-saffron/30 pt-2 text-xs">
          {quote.appliedPromo && quote.promoDiscount > 0 && (
            <div className="flex justify-between text-stone-700">
              <span>Promo ({quote.appliedPromo.code})</span>
              <span className="font-semibold text-emerald-700">
                −{CURRENCY}
                {quote.promoDiscount}
              </span>
            </div>
          )}
          {quote.promoDiscount === 0 && (
            <div className="flex justify-between text-stone-500">
              <span>Promo discount</span>
              <span>−{CURRENCY}0</span>
            </div>
          )}
          <div className="flex justify-between text-stone-700">
            <span>Points ({quote.pointsUsed})</span>
            <span className="font-semibold text-emerald-700">
              −{CURRENCY}
              {quote.pointsDiscount}
            </span>
          </div>
          <div className="flex justify-between border-t border-saffron/30 pt-1 text-sm font-bold text-pine">
            <span>Final Total</span>
            <span>
              {CURRENCY}
              {finalTotal}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

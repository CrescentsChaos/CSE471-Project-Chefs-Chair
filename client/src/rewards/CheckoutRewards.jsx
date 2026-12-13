import { useEffect, useState } from "react";
import { call } from "./api";

export default function CheckoutRewards({ restaurantId, subtotal, deliveryFee = 0, value, onChange }) {
  const [code, setCode] = useState("");
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!subtotal) return setQuote(null);
    call("/rewards/quote", "POST", { restaurantId, subtotal, ...value })
      .then((q) => { setQuote(q); setError(""); })
      .catch((e) => { setQuote(null); setError(e.message); });
  }, [restaurantId, subtotal, value]);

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
          onClick={() => onChange({ ...value, promoCode: code })}
        >
          Apply
        </button>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
        <input
          type="checkbox"
          className="accent-pine"
          checked={!!value.usePoints}
          onChange={(e) => onChange({ ...value, usePoints: e.target.checked })}
        />
        Use my reward points
      </label>

      {error && <p className="text-xs font-medium text-red-700">{error}</p>}

      {quote && (
        <div className="space-y-1 border-t border-saffron/30 pt-2 text-xs">
          <div className="flex justify-between text-stone-600">
            <span>Promo discount</span>
            <span className="font-medium text-emerald-700">−৳{quote.promoDiscount}</span>
          </div>
          <div className="flex justify-between text-stone-600">
            <span>Points ({quote.pointsUsed})</span>
            <span className="font-medium text-emerald-700">−৳{quote.pointsDiscount}</span>
          </div>
          <div className="flex justify-between border-t border-saffron/30 pt-1 text-sm font-bold text-pine">
            <span>You pay</span>
            <span>৳{Math.round((quote.total + deliveryFee) * 100) / 100}</span>
          </div>
        </div>
      )}
    </div>
  );
}

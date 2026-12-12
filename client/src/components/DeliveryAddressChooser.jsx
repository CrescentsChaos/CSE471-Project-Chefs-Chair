import { useCallback, useEffect, useRef, useState } from 'react';
import { CURRENCY } from '../constants';
import { fetchDeliveryQuotes, fetchMyAddresses } from '../api/reservationApi';
import AddressFormModal from './AddressFormModal.jsx';

// Pick one of the customer's saved delivery addresses for one restaurant.
// Every address shows its distance from the restaurant and the delivery fee; addresses outside the
// restaurant's delivery radius cannot be chosen. A new address can be added without leaving the page.
// onChange(addressId, quote) - quote is { distanceKm, radiusKm, withinRadius, deliveryFee } or null.
export default function DeliveryAddressChooser({ restaurantId, value, onChange }) {
  const [addresses, setAddresses] = useState([]);
  const [quotes, setQuotes] = useState({});
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quoteError, setQuoteError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  const load = useCallback(
    async (preferredId) => {
      setLoading(true);
      setLoadError('');
      setQuoteError('');
      try {
        const list = await fetchMyAddresses();
        let quoteMap = {};
        let quoteInfo = null;
        try {
          const data = await fetchDeliveryQuotes(restaurantId);
          quoteInfo = data.restaurant;
          quoteMap = Object.fromEntries(data.quotes.map((q) => [q.addressId, q]));
        } catch (err) {
          setQuoteError(err.message);
        }
        setAddresses(list);
        setQuotes(quoteMap);
        setInfo(quoteInfo);

        // choose: the wanted address, else the current one, else the default, else the first one in range
        const usable = (a) => quoteMap[a._id]?.withinRadius;
        const wanted = [preferredId, valueRef.current]
          .map((id) => list.find((a) => a._id === id))
          .find((a) => a && usable(a));
        const chosen = wanted || list.find((a) => a.isDefault && usable(a)) || list.find(usable) || null;
        onChangeRef.current(chosen ? chosen._id : '', chosen ? quoteMap[chosen._id] : null);
      } catch (err) {
        setLoadError(err.message);
        onChangeRef.current('', null);
      } finally {
        setLoading(false);
      }
    },
    [restaurantId]
  );

  useEffect(() => {
    load();
  }, [load]);

  const choose = (a) => onChange(a._id, quotes[a._id] || null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-stone-700">Delivery address</span>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
        >
          + Add new address
        </button>
      </div>

      {loading && <p className="text-xs text-stone-500">Loading your addresses…</p>}
      {loadError && <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{loadError}</p>}
      {quoteError && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">{quoteError}</p>}

      {!loading && !loadError && addresses.length === 0 && (
        <p className="rounded-md border border-dashed border-stone-300 bg-white px-3 py-3 text-center text-xs text-stone-600">
          You have no saved delivery addresses yet. Add one to continue.
        </p>
      )}

      <ul className="space-y-1.5">
        {addresses.map((a) => {
          const q = quotes[a._id];
          const selected = value === a._id;
          const outside = q && !q.withinRadius;
          const unavailable = !q || outside;
          return (
            <li key={a._id}>
              <button
                type="button"
                disabled={unavailable}
                aria-pressed={selected}
                onClick={() => choose(a)}
                className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected ? 'border-pine bg-pine-soft' : 'border-stone-300 bg-white hover:bg-stone-50'
                }`}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{a.label || 'Address'}</span>
                  {a.isDefault && (
                    <span className="rounded-full bg-pine px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                      Default
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-stone-600">{a.address}</span>
                {q && !outside && (
                  <span className="mt-0.5 block text-xs font-medium text-pine-dark">
                    {q.distanceKm} km · delivery fee {CURRENCY}
                    {q.deliveryFee}
                  </span>
                )}
                {outside && (
                  <span className="mt-0.5 block text-xs font-medium text-red-700">
                    {q.distanceKm} km away · outside the {q.radiusKm} km delivery area
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {info && (
        <p className="text-[11px] text-stone-500">
          This restaurant delivers within {info.radiusKm} km. Fee: {CURRENCY}
          {info.baseFee} + {CURRENCY}
          {info.feePerKm} per km (straight-line distance).
        </p>
      )}

      {showForm && (
        <AddressFormModal
          isFirst={addresses.length === 0}
          onClose={() => setShowForm(false)}
          onSaved={(saved) => {
            setShowForm(false);
            load(saved._id);
          }}
        />
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { fetchRestaurantWaitlist } from '../api/reservationApi';

// Read-only view of who is currently queueing for a table (offers and expiry run automatically on the server).
export default function OwnerWaitlist({ restaurantId }) {
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () =>
      fetchRestaurantWaitlist(restaurantId)
        .then((list) => {
          setEntries(list);
          setError('');
        })
        .catch((e) => setError(e.message));
    load();
    const poll = setInterval(load, 15000);
    return () => clearInterval(poll);
  }, [restaurantId]);

  return (
    <section className="space-y-3 pt-4">
      <h2 className="font-display text-xl text-stone-900">Waitlist ({entries.length})</h2>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {entries.length === 0 ? (
        <p className="text-sm text-stone-500">Nobody is waiting for a table.</p>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
          {entries.map((w) => (
            <li key={w._id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span>
                <strong>{w.customerName}</strong> · {w.date} at {w.startTime} · {w.partySize}{' '}
                {w.partySize === 1 ? 'guest' : 'guests'}
                {w.seatingPreference !== 'any' ? ` · ${w.seatingPreference}` : ''}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${w.status === 'Offered' ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : 'border-amber-200 bg-amber-100 text-amber-800'}`}>
                {w.status === 'Offered'
                  ? `Table ${w.offeredTableLabel} held until ${new Date(w.offerExpiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : `#${w.position} in line`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

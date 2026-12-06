import { useCallback, useEffect, useState } from 'react';
import { CURRENCY, ORDER_STATUS_STYLES } from '../constants';
import { fetchRestaurantOrders, updateOrderStatus } from '../api/reservationApi';

const FILTERS = ['All', 'Pending', 'Confirmed', 'Completed', 'Declined', 'Cancelled'];

// Orders for one partner restaurant. Accept or decline pending orders;
// "Handed over" happens when staff scan the customer's QR code (Scan QR page).
export default function OwnerOrdersPage({ restaurant }) {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      setOrders(await fetchRestaurantOrders(restaurant._id, filter));
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [restaurant._id, filter]);

  useEffect(() => {
    setLoading(true);
    load();
    const poll = setInterval(load, 15000);
    return () => clearInterval(poll);
  }, [load]);

  const change = async (order, status) => {
    setNotice(null);
    try {
      await updateOrderStatus(order._id, status);
      setNotice({ type: 'ok', text: `Order ${status.toLowerCase()}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 text-stone-900">
      <h1 className="font-display text-3xl">{restaurant.name} · Orders</h1>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === f ? 'border-pine bg-pine text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`}>
            {f}
          </button>
        ))}
      </div>

      {notice && (
        <p role={notice.type === 'error' ? 'alert' : 'status'} className={`rounded-md px-3 py-2 text-sm ${notice.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
          {notice.text}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-stone-500">Loading orders…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-600">No orders match this filter.</div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <article key={o._id} className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-semibold">{o.customerName}</h3>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_STYLES[o.status] || ''}`}>
                    {o.status === 'Completed' ? 'Handed over' : o.status}
                  </span>
                  {o.customerPhone && <span className="text-xs text-stone-500">{o.customerPhone}</span>}
                </div>
                <ul className="text-sm text-stone-700">
                  {o.items.map((i) => (
                    <li key={i.dish}>{i.quantity} × {i.name}</li>
                  ))}
                </ul>
                <p className="text-xs text-stone-600">
                  Total {CURRENCY}{o.total} ·{' '}
                  {o.fulfillment === 'delivery'
                    ? `Deliver to Chef's Chair${o.reservation ? `, table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})` : ''}`
                    : 'Customer picks up'}
                </p>
                {o.notes && <p className="text-xs text-stone-600"><strong>Notes:</strong> {o.notes}</p>}
              </div>
              {o.status === 'Pending' && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => change(o, 'Confirmed')} className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark">Confirm</button>
                  <button type="button" onClick={() => change(o, 'Declined')} className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Decline</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

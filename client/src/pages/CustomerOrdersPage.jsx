import { useCallback, useEffect, useState } from 'react';
import { CURRENCY, ORDER_STATUS_STYLES } from '../constants';
import { cancelOrder, fetchMyOrders } from '../api/reservationApi';
import QrCard from '../components/QrCard.jsx';

export default function CustomerOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      setOrders(await fetchMyOrders());
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(() => fetchMyOrders().then(setOrders).catch(() => {}), 15000);
    return () => clearInterval(poll);
  }, [load]);

  const handleCancel = async (order) => {
    if (!window.confirm(`Cancel your order from ${order.restaurant?.name || 'this restaurant'}?`)) return;
    try {
      await cancelOrder(order._id);
      setNotice({ type: 'ok', text: 'Order cancelled.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 text-stone-900">
      <h1 className="font-display text-3xl">My Orders</h1>

      {notice && (
        <p role={notice.type === 'error' ? 'alert' : 'status'} className={`rounded-md px-3 py-2 text-sm ${notice.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
          {notice.text}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-stone-500">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <h2 className="font-display text-xl">No orders yet</h2>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <article key={o._id} className="space-y-3 rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="font-display text-lg">{o.restaurant?.name || 'Restaurant'}</h3>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_STYLES[o.status] || ''}`}>
                    {o.status === 'Completed' ? 'Handed over' : o.status}
                  </span>
                </div>
                <span className="text-sm font-semibold">{CURRENCY}{o.total}</span>
              </div>
              <ul className="text-sm text-stone-700">
                {o.items.map((i) => (
                  <li key={i.dish}>
                    {i.quantity} × {i.name}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-stone-600">
                {o.fulfillment === 'delivery'
                  ? `Delivery to Chef's Chair${o.reservation ? `, table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})` : ''}`
                  : 'Pickup at the restaurant'}
              </p>
              {o.status === 'Confirmed' && o.qr && <QrCard qr={o.qr} title="Handover code" />}
              {o.status === 'Pending' && (
                <button type="button" onClick={() => handleCancel(o)} className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50">
                  Cancel order
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

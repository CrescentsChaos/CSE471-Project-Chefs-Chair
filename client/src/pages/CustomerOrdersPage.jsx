import { useCallback, useEffect, useState } from 'react';
import { CURRENCY, FULFILLMENT_LABELS, ORDER_STATUS_STYLES } from '../constants';
import {
  cancelOrder,
  cancelRecurringPlan,
  downloadReceipt,
  fetchDeliverySlots,
  fetchMyOrders,
  fetchMyRecurringPlans,
  rescheduleOrder,
} from '../api/reservationApi';
import QrCard from '../components/QrCard.jsx';
import DeliveryAddressChooser from '../components/DeliveryAddressChooser.jsx';
import EditOrderModal from '../components/EditOrderModal.jsx';
import ReviewButton from '../reviews/ReviewButton.jsx';

function getTodayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function formatCutoffLabel(cutoffAt, nowMs) {
  if (!cutoffAt) return null;
  const cutoffMs = new Date(cutoffAt).getTime();
  const diffMs = cutoffMs - nowMs;
  if (diffMs <= 0) return { passed: true, text: 'Cutoff passed' };
  const mins = Math.ceil(diffMs / 60000);
  if (mins >= 120) {
    const hrs = Math.floor(mins / 60);
    return { passed: false, text: `${hrs}h ${mins % 60}m left to modify/cancel` };
  }
  return { passed: false, text: `${mins}m left to modify/cancel` };
}

function RescheduleOrderModal({ order, onClose, onSaved }) {
  const today = getTodayLocal();
  const [date, setDate] = useState(order.scheduledDate || today);
  const [slotsData, setSlotsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedStart, setSelectedStart] = useState(order.slotStartTime || '');
  const [addressId, setAddressId] = useState(order.addressId || order.deliveryAddressId || '');
  const handleAddressChange = useCallback((id) => setAddressId(id), []);
  const seatOrder = Boolean(order.reservation); // delivered to a Chef's Chair seat: no address
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const restaurantId = order.restaurant?._id || order.restaurant;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchDeliverySlots(restaurantId, date)
      .then((data) => {
        if (cancelled) return;
        setSlotsData(data);
        const valid = (data.slots || []).some((s) => s.slotStartTime === selectedStart && s.available);
        if (!valid && !(date === order.scheduledDate && selectedStart === order.slotStartTime)) {
          setSelectedStart('');
        }
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, date]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStart) return setError('Select a delivery time slot.');
    if (!seatOrder && !addressId) return setError('Choose a delivery address inside the delivery area.');
    setSaving(true);
    setError('');
    try {
      await rescheduleOrder(order._id, {
        scheduledDate: date,
        slotStartTime: selectedStart,
        addressId: seatOrder ? undefined : addressId,
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/50 p-4 text-stone-900"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        className="my-8 w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-stone-200 pb-3">
          <h2 className="font-display text-xl">Reschedule Delivery</h2>
          <button type="button" onClick={onClose} className="rounded border px-2 py-0.5 text-sm">
            ✕
          </button>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="resched-date">
            New Delivery Date
          </label>
          <input
            id="resched-date"
            type="date"
            min={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="input"
            required
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="resched-slot">
            New Time Slot
          </label>
          <select
            id="resched-slot"
            value={selectedStart}
            onChange={(e) => setSelectedStart(e.target.value)}
            disabled={loading}
            className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
            required
          >
            <option value="">{loading ? 'Loading slots…' : 'Select a time slot'}</option>
            {(slotsData?.slots || []).map((s) => (
              <option key={s.slotStartTime} value={s.slotStartTime} disabled={!s.available}>
                {s.label}{' '}
                {s.isPastOrTooSoon
                  ? '(Unavailable)'
                  : s.isFull
                  ? '(Full)'
                  : `(${s.remainingCapacity} left)`}
              </option>
            ))}
          </select>
        </div>

        {!seatOrder && (
          <DeliveryAddressChooser restaurantId={restaurantId} value={addressId} onChange={handleAddressChange} />
        )}

        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-pine px-4 py-1.5 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Schedule'}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function CustomerOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [rescheduling, setRescheduling] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const [orderList, planList] = await Promise.all([
        fetchMyOrders(),
        fetchMyRecurringPlans().catch(() => []),
      ]);
      setOrders(orderList);
      setPlans(planList);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(() => {
      fetchMyOrders().then(setOrders).catch(() => {});
      fetchMyRecurringPlans().then(setPlans).catch(() => {});
    }, 15000);
    const clock = setInterval(() => setNowMs(Date.now()), 30000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, [load]);

  const handleCancel = async (order) => {
    if (!window.confirm(`Cancel your order from ${order.restaurant?.name || 'this restaurant'}?`)) return;
    setNotice(null);
    try {
      await cancelOrder(order._id);
      setNotice({ type: 'ok', text: 'Order cancelled.' });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleReceipt = async (order) => {
    setNotice(null);
    try {
      await downloadReceipt(order._id);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleCancelPlan = async (plan) => {
    if (
      !window.confirm(
        `Cancel remaining scheduled deliveries for your ${plan.frequency} plan at ${plan.restaurant?.name || 'this restaurant'}?`
      )
    ) {
      return;
    }
    setNotice(null);
    try {
      const res = await cancelRecurringPlan(plan._id);
      setNotice({
        type: 'ok',
        text: `Recurring plan cancelled (${res.cancelledOrderCount} upcoming deliveries cancelled${res.skippedPastCutoffCount ? `, ${res.skippedPastCutoffCount} past cutoff kept` : ''}).`,
      });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const activePlans = plans.filter((p) => p.status === 'Active');

  return (
    <div className="mx-auto max-w-4xl space-y-6 text-stone-900">
      <h1 className="font-display text-3xl">My Orders</h1>

      {notice && (
        <p
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-sm ${
            notice.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.text}
        </p>
      )}

      {activePlans.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl">Active Recurring Plans ({activePlans.length})</h2>
          <div className="space-y-2.5">
            {activePlans.map((p) => (
              <div
                key={p._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4"
              >
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold text-indigo-950">
                    {p.restaurant?.name || 'Restaurant'} ·{' '}
                    <span className="capitalize">{p.frequency.replace('_', ' ')}</span> ({p.timeSlot})
                  </p>
                  <p className="text-xs text-indigo-800">
                    From {p.startDate}
                    {p.endDate ? ` to ${p.endDate}` : ''} · {p.deliveryAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCancelPlan(p)}
                  className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Cancel Recurring Series
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <p className="text-sm text-stone-500">Loading your orders…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <h2 className="font-display text-xl">No orders yet</h2>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => {
            const isScheduled = o.deliveryType === 'scheduled';
            const isRecurring = Boolean(o.recurringPlan);
            const cutoffInfo = isScheduled ? formatCutoffLabel(o.cutoffAt, nowMs) : null;
            const canRescheduleScheduled =
              isScheduled && ['Pending', 'Confirmed'].includes(o.status) && !cutoffInfo?.passed;
            const canEditOrCancel =
              o.status === 'Pending' && (!isScheduled || !cutoffInfo?.passed);
            const isLockedActive = ['Confirmed', 'Preparing', 'Ready', 'Out for Delivery'].includes(o.status);

            return (
              <article
                key={o._id}
                className="space-y-3 rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg">{o.restaurant?.name || 'Restaurant'}</h3>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_STYLES[o.status] || ''}`}
                    >
                      {o.status === 'Completed' ? 'Delivered / Handed over' : o.status}
                    </span>

                    <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                      {FULFILLMENT_LABELS[o.fulfillment] || o.fulfillment}
                    </span>

                    {o.fulfillment === 'delivery' && (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          isRecurring
                            ? 'border-indigo-200 bg-indigo-100 text-indigo-800'
                            : isScheduled
                            ? 'border-sky-200 bg-sky-100 text-sky-800'
                            : 'border-stone-200 bg-stone-100 text-stone-700'
                        }`}
                      >
                        {isRecurring
                          ? `Recurring · ${o.scheduledDate} · ${o.scheduledTimeSlot}`
                          : isScheduled
                          ? `Scheduled · ${o.scheduledDate} · ${o.scheduledTimeSlot}`
                          : 'ASAP'}
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-semibold">
                    {CURRENCY}
                    {o.total}
                  </span>
                </div>

                <ul className="space-y-1 text-sm text-stone-700">
                  {o.items.map((i) => (
                    <li key={i.dish}>
                      <span>
                        {i.quantity} × {i.name}
                      </span>
                      {i.specialInstructions && (
                        <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">
                          Note: {i.specialInstructions}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {o.fulfillment === 'delivery' && o.distanceKm != null && (
                  <p className="text-xs text-stone-600">
                    Delivery fee {CURRENCY}
                    {o.deliveryFee} · {o.distanceKm} km from the restaurant
                  </p>
                )}
                {o.discount > 0 && (
                  <p className="text-xs font-medium text-emerald-700">
                    Discount &amp; rewards applied: −{CURRENCY}
                    {o.discount}
                  </p>
                )}

                <p className="text-xs text-stone-600">
                  {o.fulfillment === 'delivery'
                    ? isScheduled
                      ? `Scheduled delivery to ${o.deliveryAddress || "Chef's Chair"}`
                      : o.reservation
                      ? `Deliver to Chef's Chair, table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})`
                      : o.deliveryAddress
                      ? `ASAP delivery to ${o.deliveryAddress}`
                      : "Delivery to Chef's Chair"
                    : o.fulfillment === 'dine-in'
                    ? o.reservation
                      ? `Dine-in pre-order · Table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})`
                      : 'Dine-in pre-order at restaurant'
                    : 'Takeaway / Pickup at the restaurant'}
                </p>

                {o.notes && (
                  <p className="text-xs text-stone-600">
                    <strong>Order notes:</strong> {o.notes}
                  </p>
                )}

                {isScheduled && cutoffInfo && ['Pending', 'Confirmed'].includes(o.status) && (
                  <p
                    className={`text-xs font-medium ${
                      cutoffInfo.passed ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {cutoffInfo.passed ? 'Cutoff passed' : cutoffInfo.text}
                  </p>
                )}

                {o.status === 'Confirmed' && o.deliveryType === 'scheduled' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {o.calendarSyncStatus === 'synced' ? (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800">
                        Synced to Google Calendar
                      </span>
                    ) : (
                      <span className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 font-medium text-stone-600">
                        Calendar link ready
                      </span>
                    )}
                    {o.googleCalendarHtmlLink && (
                      <a
                        href={o.googleCalendarHtmlLink}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-pine underline hover:text-pine-dark"
                      >
                        Open in Google Calendar ↗
                      </a>
                    )}
                  </div>
                )}

                {o.status === 'Confirmed' && o.qr && <QrCard qr={o.qr} title="Handover code" />}

                <div className="flex flex-wrap items-center gap-2">
                  {o.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        disabled={!canEditOrCancel}
                        title={!canEditOrCancel ? 'Cutoff passed' : 'Edit dishes, quantities, instructions or notes'}
                        onClick={() => setEditingOrder(o)}
                        className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Edit Order
                      </button>
                      <button
                        type="button"
                        disabled={!canEditOrCancel}
                        title={!canEditOrCancel ? 'Cutoff passed' : 'Cancel this order'}
                        onClick={() => handleCancel(o)}
                        className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Cancel Order
                      </button>
                    </>
                  )}

                  {isScheduled && ['Pending', 'Confirmed'].includes(o.status) && (
                    <button
                      type="button"
                      disabled={!canRescheduleScheduled}
                      title={
                        !canRescheduleScheduled
                          ? 'Cutoff passed'
                          : 'Reschedule delivery date or time slot'
                      }
                      onClick={() => setRescheduling(o)}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Reschedule
                    </button>
                  )}

                  {['Delivered', 'Completed'].includes(o.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleReceipt(o)}
                        className="rounded-md border border-pine bg-pine-soft px-3 py-1.5 text-sm font-medium text-pine-dark hover:bg-pine hover:text-white"
                      >
                        Download Receipt (PDF)
                      </button>
                      <ReviewButton
                        restaurantId={o.restaurant?._id || o.restaurant}
                        dishes={o.items}
                        label="Rate & Review"
                      />
                    </>
                  )}

                  {isLockedActive && (
                    <span className="text-xs text-stone-500">
                      Order accepted ({o.status}) — editing and cancellation are no longer available.
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {rescheduling && (
        <RescheduleOrderModal
          order={rescheduling}
          onClose={() => setRescheduling(null)}
          onSaved={() => {
            setRescheduling(null);
            setNotice({ type: 'ok', text: 'Delivery rescheduled.' });
            load();
          }}
        />
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSaved={() => {
            setEditingOrder(null);
            setNotice({ type: 'ok', text: 'Order updated.' });
            load();
          }}
        />
      )}
    </div>
  );
}

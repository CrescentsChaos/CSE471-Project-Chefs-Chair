import { useCallback, useEffect, useState } from 'react';
import { CURRENCY, FULFILLMENT_LABELS, ORDER_STATUS_STYLES } from '../constants';
import {
  fetchRestaurantOrders,
  fetchRestaurantScheduleQueue,
  updateOrderStatus,
  updateRecurringPlanStatus,
  updateRestaurantDeliverySettings,
} from '../api/reservationApi';

const FILTERS = [
  'All',
  'Pending',
  'Confirmed',
  'Preparing',
  'Ready',
  'Out for Delivery',
  'Delivered',
  'Completed',
  'Declined',
  'Cancelled',
];

function getTodayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Orders for one partner restaurant. Includes "All Orders" and "Delivery Schedule Queue" views.
export default function OwnerOrdersPage({ restaurant }) {
  const [tab, setTab] = useState('queue'); // 'queue' | 'all'
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('All');

  const [queueDate, setQueueDate] = useState(() => getTodayLocal());
  const [queueData, setQueueData] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState({
    openTime: restaurant.deliveryHours?.openTime || '10:00',
    closeTime: restaurant.deliveryHours?.closeTime || '22:00',
    prepTimeMinutes: restaurant.prepTimeMinutes ?? 30,
    slotDurationMinutes: restaurant.slotDurationMinutes ?? 30,
    maxOrdersPerSlot: restaurant.maxOrdersPerSlot ?? 5,
    cutoffMinutesBeforeSlot: restaurant.cutoffMinutesBeforeSlot ?? 60,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      setOrders(await fetchRestaurantOrders(restaurant._id, filter));
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [restaurant._id, filter]);

  const loadQueue = useCallback(async () => {
    try {
      const data = await fetchRestaurantScheduleQueue(restaurant._id, queueDate);
      setQueueData(data);
      setSettings((prev) => ({
        ...prev,
        openTime: data.deliveryHours?.openTime || prev.openTime,
        closeTime: data.deliveryHours?.closeTime || prev.closeTime,
        prepTimeMinutes: data.prepTimeMinutes ?? prev.prepTimeMinutes,
        slotDurationMinutes: data.slotDurationMinutes ?? prev.slotDurationMinutes,
        maxOrdersPerSlot: data.maxOrdersPerSlot ?? prev.maxOrdersPerSlot,
        cutoffMinutesBeforeSlot: data.cutoffMinutesBeforeSlot ?? prev.cutoffMinutesBeforeSlot,
      }));
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [restaurant._id, queueDate]);

  useEffect(() => {
    setLoading(true);
    const run = tab === 'queue' ? loadQueue : loadAll;
    run();
    const poll = setInterval(run, 15000);
    return () => clearInterval(poll);
  }, [tab, loadAll, loadQueue]);

  const change = async (order, status) => {
    setNotice(null);
    try {
      await updateOrderStatus(order._id, status);
      setNotice({ type: 'ok', text: `Order ${status.toLowerCase()}.` });
      if (tab === 'queue') await loadQueue();
      else await loadAll();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const changeSeries = async (order, status) => {
    const planId = order.recurringPlan?._id || order.recurringPlan;
    if (!planId) return;
    setNotice(null);
    try {
      const res = await updateRecurringPlanStatus(planId, status);
      setNotice({
        type: 'ok',
        text:
          status === 'Confirmed'
            ? `Confirmed all ${res.updatedCount} recurring deliveries and synced to Google Calendar.`
            : `Declined all ${res.updatedCount} recurring deliveries in the series.`,
      });
      if (tab === 'queue') await loadQueue();
      else await loadAll();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setNotice(null);
    try {
      await updateRestaurantDeliverySettings(restaurant._id, {
        deliveryHours: { openTime: settings.openTime, closeTime: settings.closeTime },
        prepTimeMinutes: Number(settings.prepTimeMinutes),
        slotDurationMinutes: Number(settings.slotDurationMinutes),
        maxOrdersPerSlot: Number(settings.maxOrdersPerSlot),
        cutoffMinutesBeforeSlot: Number(settings.cutoffMinutesBeforeSlot),
      });
      setNotice({ type: 'ok', text: 'Delivery slot settings saved.' });
      setShowSettings(false);
      await loadQueue();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setSavingSettings(false);
    }
  };

  const renderOrderRow = (o) => (
    <article
      key={o._id}
      className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{o.customerName}</h3>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_STYLES[o.status] || ''}`}
          >
            {o.status === 'Completed' ? 'Delivered / Handed over' : o.status}
          </span>
          <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
            {FULFILLMENT_LABELS[o.fulfillment] || o.fulfillment}
          </span>
          {o.deliveryType === 'scheduled' && (
            <span className="rounded-full border border-sky-200 bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
              {o.recurringPlan
                ? (o.pendingSeriesCount || 0) > 1
                  ? `Recurring · ${o.pendingSeriesCount} pending in series`
                  : 'Recurring'
                : 'Scheduled'}
            </span>
          )}
          {o.status === 'Confirmed' && o.deliveryType === 'scheduled' && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                o.calendarSyncStatus === 'synced'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {o.calendarSyncStatus === 'synced'
                ? 'Calendar Synced'
                : o.calendarSyncStatus === 'failed'
                ? 'Calendar Sync Failed'
                : 'Calendar Pending OAuth'}
            </span>
          )}
          {o.customerPhone && <span className="text-xs text-stone-500">{o.customerPhone}</span>}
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
        <p className="text-xs text-stone-600">
          Total {CURRENCY}
          {o.total}
          {o.distanceKm != null ? ` (incl. ${CURRENCY}${o.deliveryFee} delivery · ${o.distanceKm} km)` : ''} ·{' '}
          {o.fulfillment === 'delivery'
            ? o.deliveryType === 'scheduled'
              ? `${o.scheduledDate} (${o.scheduledTimeSlot}) → ${o.deliveryAddress || "Chef's Chair"}`
              : o.reservation
              ? `Deliver to Chef's Chair, table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})`
              : o.deliveryAddress
              ? `ASAP delivery → ${o.deliveryAddress}`
              : 'ASAP delivery'
            : o.fulfillment === 'dine-in'
            ? o.reservation
              ? `Dine-in pre-order · Table ${o.reservation.tableNumber || o.reservation.tableLabel} (${o.reservation.date}, ${o.reservation.timeSlot || o.reservation.startTime})`
              : 'Dine-in pre-order'
            : 'Takeaway / Customer picks up'}
        </p>
        {o.notes && (
          <p className="text-xs text-stone-600">
            <strong>Notes:</strong> {o.notes}
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {o.status === 'Pending' && (
          <>
            <button
              type="button"
              onClick={() => change(o, 'Confirmed')}
              className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark"
            >
              Accept / Confirm
            </button>
            <button
              type="button"
              onClick={() => change(o, 'Declined')}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Decline
            </button>
            {o.recurringPlan && (o.pendingSeriesCount || 0) > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => changeSeries(o, 'Confirmed')}
                  className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Confirm All ({o.pendingSeriesCount})
                </button>
                <button
                  type="button"
                  onClick={() => changeSeries(o, 'Declined')}
                  className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  Decline All
                </button>
              </>
            )}
          </>
        )}
        {o.status === 'Confirmed' && (
          <>
            <button
              type="button"
              onClick={() => change(o, 'Preparing')}
              className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
            >
              Preparing
            </button>
            <button
              type="button"
              onClick={() => change(o, 'Ready')}
              className="rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              Ready
            </button>
            <button
              type="button"
              onClick={() => change(o, 'Cancelled')}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel
            </button>
          </>
        )}
        {o.status === 'Preparing' && (
          <>
            <button
              type="button"
              onClick={() => change(o, 'Ready')}
              className="rounded-md bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
            >
              Mark Ready
            </button>
            {o.fulfillment === 'delivery' && (
              <button
                type="button"
                onClick={() => change(o, 'Out for Delivery')}
                className="rounded-md border border-purple-300 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-800 hover:bg-purple-100"
              >
                Out for Delivery
              </button>
            )}
            <button
              type="button"
              onClick={() => change(o, 'Cancelled')}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel
            </button>
          </>
        )}
        {o.status === 'Ready' && (
          <>
            {o.fulfillment === 'delivery' && (
              <button
                type="button"
                onClick={() => change(o, 'Out for Delivery')}
                className="rounded-md bg-purple-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-800"
              >
                Out for Delivery
              </button>
            )}
            <button
              type="button"
              onClick={() => change(o, 'Delivered')}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              {o.fulfillment === 'delivery' ? 'Mark Delivered' : 'Mark Handed Over'}
            </button>
            <button
              type="button"
              onClick={() => change(o, 'Cancelled')}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel
            </button>
          </>
        )}
        {o.status === 'Out for Delivery' && (
          <>
            <button
              type="button"
              onClick={() => change(o, 'Delivered')}
              className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Mark Delivered
            </button>
            <button
              type="button"
              onClick={() => change(o, 'Cancelled')}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </article>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 text-stone-900">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl">{restaurant.name} · Orders</h1>

        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'queue' ? 'bg-pine text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            Delivery Schedule Queue
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
              tab === 'all' ? 'bg-pine text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            All Orders
          </button>
        </div>
      </div>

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

      {tab === 'queue' ? (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <label htmlFor="queue-date" className="text-xs font-semibold text-stone-600">
                Schedule Date:
              </label>
              <input
                id="queue-date"
                type="date"
                value={queueDate}
                onChange={(e) => setQueueDate(e.target.value)}
                className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              {showSettings ? 'Hide Slot Settings' : 'Delivery Slot Settings'}
            </button>
          </div>

          {showSettings && (
            <form
              onSubmit={handleSaveSettings}
              className="space-y-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
            >
              <h2 className="font-display text-lg">Delivery Slot Settings</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Delivery Open Time
                  </label>
                  <input
                    type="time"
                    value={settings.openTime}
                    onChange={(e) => setSettings({ ...settings, openTime: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Delivery Close Time
                  </label>
                  <input
                    type="time"
                    value={settings.closeTime}
                    onChange={(e) => setSettings({ ...settings, closeTime: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Slot Length (mins)
                  </label>
                  <input
                    type="number"
                    min={15}
                    step={15}
                    value={settings.slotDurationMinutes}
                    onChange={(e) => setSettings({ ...settings, slotDurationMinutes: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Prep Time Buffer (mins)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={settings.prepTimeMinutes}
                    onChange={(e) => setSettings({ ...settings, prepTimeMinutes: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Max Orders Per Slot
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={settings.maxOrdersPerSlot}
                    onChange={(e) => setSettings({ ...settings, maxOrdersPerSlot: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Customer Cutoff Before Slot (mins)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={15}
                    value={settings.cutoffMinutesBeforeSlot}
                    onChange={(e) =>
                      setSettings({ ...settings, cutoffMinutesBeforeSlot: e.target.value })
                    }
                    className="input"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-md bg-pine px-4 py-1.5 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
                >
                  {savingSettings ? 'Saving…' : 'Save Slot Settings'}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <p className="text-sm text-stone-500">Loading schedule queue…</p>
          ) : (
            <>
              <div className="space-y-3">
                <h2 className="font-display text-xl">
                  ASAP Orders ({queueData?.asapOrders?.length || 0})
                </h2>
                {!queueData?.asapOrders?.length ? (
                  <p className="text-sm text-stone-500">No pending or active ASAP orders.</p>
                ) : (
                  <div className="space-y-3">{queueData.asapOrders.map(renderOrderRow)}</div>
                )}
              </div>

              <div className="space-y-4">
                <h2 className="font-display text-xl">
                  Scheduled Delivery Slots ({queueDate})
                </h2>
                {!queueData?.slotBuckets?.length ? (
                  <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
                    No scheduled deliveries for {queueDate}.
                  </div>
                ) : (
                  queueData.slotBuckets.map((bucket) => (
                    <div key={bucket.slotStartTime} className="space-y-2.5">
                      <div className="flex items-center justify-between border-b border-stone-200 pb-1.5">
                        <h3 className="font-semibold text-stone-900">{bucket.label}</h3>
                        <span className="rounded-full bg-stone-100 px-3 py-0.5 text-xs font-semibold text-stone-700">
                          {bucket.bookedCount} / {bucket.maxOrdersPerSlot} orders
                        </span>
                      </div>
                      <div className="space-y-2.5">{bucket.orders.map(renderOrderRow)}</div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  filter === f
                    ? 'border-pine bg-pine text-white'
                    : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="text-sm text-stone-500">Loading orders…</p>
          ) : orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-600">
              No orders match this filter.
            </div>
          ) : (
            <div className="space-y-3">{orders.map(renderOrderRow)}</div>
          )}
        </section>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CURRENCY } from '../constants';
import {
  createOrder,
  createRecurringOrder,
  fetchCalendarAuthUrl,
  fetchCalendarStatus,
  fetchDeliverySlots,
  fetchMyReservations,
  loadProfile,
  saveProfile,
} from '../api/reservationApi';
import DeliveryAddressChooser from './DeliveryAddressChooser.jsx';
import CheckoutRewards from '../rewards/CheckoutRewards';

const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

function getTodayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDaysLocal(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function countMatchingDates({ startDate, endDate, frequency, daysOfWeek }) {
  if (!startDate || !endDate || endDate < startDate) return 0;
  const allowed =
    frequency === 'daily'
      ? null
      : frequency === 'weekdays'
      ? new Set([1, 2, 3, 4, 5])
      : new Set(daysOfWeek);
  if (allowed && allowed.size === 0) return 0;

  let count = 0;
  for (let i = 0; i < 365 && count < 30; i++) {
    const candidate = addDaysLocal(startDate, i);
    if (candidate > endDate) break;
    const [y, m, d] = candidate.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (!allowed || allowed.has(dow)) count += 1;
  }
  return count;
}

// Review the cart and place an order with one partner restaurant.
// Supports pickup, ASAP delivery (seat or address), Scheduled delivery, and Recurring delivery.
export default function OrderModal({
  restaurantId,
  restaurantName,
  cart,
  initialRewards = null,
  onChangeQty,
  onSetQuantity,
  onSetInstructions,
  onClearCart,
  onClose,
  onPlaced,
  onViewOrders,
}) {
  const today = useMemo(() => getTodayLocal(), []);
  const profile = useMemo(() => loadProfile(), []);

  const [fulfillment, setFulfillment] = useState('delivery');
  const [deliveryMode, setDeliveryMode] = useState('asap'); // 'asap' | 'scheduled' | 'recurring'

  // ASAP seat reservation link (when chosen, there is no address and no delivery fee)
  const [reservations, setReservations] = useState([]);
  const [reservationId, setReservationId] = useState('');

  // Scheduled & Recurring delivery state
  const [scheduledDate, setScheduledDate] = useState(today);
  const [endDate, setEndDate] = useState(() => addDaysLocal(today, 13));
  const [frequency, setFrequency] = useState('weekdays');
  const [daysOfWeek, setDaysOfWeek] = useState([1, 3, 5]);
  const [slotsData, setSlotsData] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [selectedSlotStart, setSelectedSlotStart] = useState('');
  // Saved delivery address + its distance / delivery fee for this restaurant (from DeliveryAddressChooser)
  const [addressId, setAddressId] = useState('');
  const [addressQuote, setAddressQuote] = useState(null);
  const [rewards, setRewards] = useState(
    () => initialRewards || { promoCode: '', usePoints: false }
  );
  const [rewardQuote, setRewardQuote] = useState(null);
  const handleAddressChange = useCallback((id, quote) => {
    setAddressId(id);
    setAddressQuote(quote);
  }, []);

  // Contact + Notes
  const [customerName, setCustomerName] = useState(profile.name);
  const [customerEmail, setCustomerEmail] = useState(profile.email);
  const [customerPhone, setCustomerPhone] = useState(profile.phone);
  const [notes, setNotes] = useState('');

  // Google Calendar connection state
  const [calendarStatus, setCalendarStatus] = useState({ connected: false, email: '', oauthConfigured: false });
  const [calendarMsg, setCalendarMsg] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [placedResult, setPlacedResult] = useState(null);

  useEffect(() => {
    fetchMyReservations()
      .then((list) => {
        const usable = list.filter(
          (r) =>
            ['Pending', 'Confirmed', 'CheckedIn', 'Checked-In'].includes(r.status) &&
            new Date(`${r.date}T${r.endTime}:00`).getTime() > Date.now()
        );
        setReservations(usable);
        setReservationId((current) => current || usable[0]?._id || '');
      })
      .catch(() => {});

    const refreshCalendar = () =>
      fetchCalendarStatus()
        .then(setCalendarStatus)
        .catch(() => {});

    refreshCalendar();
    window.addEventListener('focus', refreshCalendar);
    return () => window.removeEventListener('focus', refreshCalendar);
  }, []);

  // Load dynamic delivery slots whenever scheduled/recurring mode or date changes
  useEffect(() => {
    if (fulfillment !== 'delivery' || deliveryMode === 'asap' || !scheduledDate) return;
    let cancelled = false;
    setLoadingSlots(true);
    setSlotsError('');

    fetchDeliverySlots(restaurantId, scheduledDate)
      .then((data) => {
        if (cancelled) return;
        setSlotsData(data);
        const stillValid = (data.slots || []).some(
          (s) => s.slotStartTime === selectedSlotStart && s.available
        );
        if (!stillValid) setSelectedSlotStart('');
      })
      .catch((err) => {
        if (cancelled) return;
        setSlotsData(null);
        setSlotsError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, fulfillment, deliveryMode, scheduledDate]);

  const total = cart.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);
  // Delivery to a Chef's Chair seat and pickup have no address and no delivery fee
  const seatDelivery = fulfillment === 'delivery' && deliveryMode === 'asap' && Boolean(reservationId);
  const needsAddress = fulfillment === 'delivery' && !seatDelivery;
  const deliveryFee = needsAddress && addressQuote?.withinRadius ? addressQuote.deliveryFee : 0;
  const isRecurringDelivery = fulfillment === 'delivery' && deliveryMode === 'recurring';
  const totalDiscount =
    !isRecurringDelivery && rewardQuote
      ? Math.round((rewardQuote.promoDiscount + rewardQuote.pointsDiscount) * 100) / 100
      : 0;
  const grandTotal = Math.max(0, Math.round((total - totalDiscount) * 100) / 100) + deliveryFee;
  const recurringPreviewCount = useMemo(
    () =>
      deliveryMode === 'recurring'
        ? countMatchingDates({ startDate: scheduledDate, endDate, frequency, daysOfWeek })
        : 0,
    [deliveryMode, scheduledDate, endDate, frequency, daysOfWeek]
  );

  const toggleDay = (day) => {
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const handleConnectCalendar = async () => {
    setCalendarMsg('');
    try {
      const res = await fetchCalendarAuthUrl(customerEmail.trim());
      if (res.configured && res.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
        setCalendarMsg('Complete Google sign-in in the new tab, then place your order.');
      } else {
        setCalendarMsg(
          res.message ||
            'Google Calendar OAuth is not configured in server/.env yet — a manual Add-to-Calendar link will still be generated on confirmation.'
        );
      }
    } catch (err) {
      setCalendarMsg(err.message);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (cart.length === 0) return setError('Your order is empty.');
    if (!customerName.trim()) return setError('Please enter your name.');
    if (!/^\S+@\S+\.\S+$/.test(customerEmail.trim())) {
      return setError('Please enter a valid email address.');
    }

    if (fulfillment === 'delivery') {
      if (needsAddress) {
        if (!addressId) return setError("Choose a saved delivery address (or add a new one), or deliver to your Chef's Chair seat.");
        if (!addressQuote?.withinRadius) return setError("That address is outside this restaurant's delivery area.");
      }
      if (deliveryMode !== 'asap' && !selectedSlotStart) {
        return setError('Please select an available delivery time slot.');
      }
      if (deliveryMode === 'recurring' && recurringPreviewCount === 0) {
        return setError('No delivery dates match your recurring schedule range.');
      }
    }

    setSubmitting(true);
    try {
      saveProfile({
        name: customerName.trim(),
        email: customerEmail.trim(),
        phone: customerPhone.trim(),
      });

      const base = {
        restaurantId,
        items: cart.map((i) => ({
          dishId: i.dish._id,
          quantity: i.quantity,
          specialInstructions: (i.specialInstructions || '').trim(),
        })),
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
      };

      if (fulfillment === 'delivery' && deliveryMode === 'recurring') {
        const result = await createRecurringOrder({
          ...base,
          addressId,
          frequency,
          daysOfWeek: frequency === 'weekly_custom' ? daysOfWeek : undefined,
          slotStartTime: selectedSlotStart,
          startDate: scheduledDate,
          endDate,
        });
        setPlacedResult({ kind: 'recurring', ...result });
        onPlaced(result);
      } else {
        const selectedReservation =
          (fulfillment === 'delivery' && deliveryMode === 'asap') || fulfillment === 'dine-in'
            ? reservationId || undefined
            : undefined;
        const order = await createOrder({
          ...base,
          fulfillment,
          deliveryType: fulfillment === 'delivery' && deliveryMode === 'scheduled' ? 'scheduled' : 'asap',
          reservationId: selectedReservation,
          addressId: needsAddress ? addressId : undefined,
          rewards,
          scheduledDate: fulfillment === 'delivery' && deliveryMode === 'scheduled' ? scheduledDate : undefined,
          slotStartTime: fulfillment === 'delivery' && deliveryMode === 'scheduled' ? selectedSlotStart : undefined,
        });
        setPlacedResult({ kind: 'single', order });
        onPlaced(order);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const availableSlots = slotsData?.slots || [];

  return (
    <div
      className="fixed inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/50 p-4 text-stone-900"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="my-6 w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <h2 className="font-display text-2xl">Your order · {restaurantName}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        {placedResult ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
              {placedResult.kind === 'recurring' ? (
                <>
                  <h3 className="font-display text-xl">Recurring delivery plan created</h3>
                  <p className="mt-2 text-sm">
                    Scheduled <strong>{placedResult.orders.length}</strong> deliveries (
                    {placedResult.plan.timeSlot}) from {placedResult.plan.startDate}
                    {placedResult.plan.endDate ? ` to ${placedResult.plan.endDate}` : ''}.
                  </p>
                  {placedResult.skippedDates?.length > 0 && (
                    <p className="mt-2 text-xs text-amber-800">
                      Skipped full/unavailable dates:{' '}
                      {placedResult.skippedDates.map((s) => `${s.date} (${s.reason})`).join(', ')}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h3 className="font-display text-xl">
                    {placedResult.order.deliveryType === 'scheduled'
                      ? 'Scheduled delivery placed'
                      : 'Order placed'}
                  </h3>
                  <p className="mt-2 text-sm">
                    Total {CURRENCY}
                    {placedResult.order.total}
                    {placedResult.order.deliveryFee > 0 ? ` (includes ${CURRENCY}${placedResult.order.deliveryFee} delivery)` : ''}.{' '}
                    {placedResult.order.deliveryType === 'scheduled'
                      ? `Scheduled for ${placedResult.order.scheduledDate} (${placedResult.order.scheduledTimeSlot}). Calendar sync triggers upon confirmation.`
                      : 'You get a QR code once the restaurant confirms it.'}
                  </p>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewOrders();
                }}
                className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Go to My Orders
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-5">
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
              {cart.map(({ dish, quantity, specialInstructions }) => (
                <li key={dish._id} className="space-y-1.5 px-3 py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 truncate font-medium">{dish.name}</span>
                    <span className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Fewer ${dish.name}`}
                        onClick={() =>
                          onSetQuantity ? onSetQuantity(dish._id, quantity - 1) : onChangeQty(dish._id, -1)
                        }
                        className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100"
                      >
                        −
                      </button>
                      <span className="w-5 text-center">{quantity}</span>
                      <button
                        type="button"
                        aria-label={`More ${dish.name}`}
                        onClick={() =>
                          onSetQuantity ? onSetQuantity(dish._id, quantity + 1) : onChangeQty(dish._id, 1)
                        }
                        className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100"
                      >
                        +
                      </button>
                      {onSetQuantity && (
                        <button
                          type="button"
                          onClick={() => onSetQuantity(dish._id, 0)}
                          className="ml-1 text-xs font-medium text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </span>
                    <span className="w-20 text-right text-stone-700">
                      {CURRENCY}
                      {Math.round(dish.price * quantity * 100) / 100}
                    </span>
                  </div>
                  {onSetInstructions && (
                    <input
                      type="text"
                      maxLength={200}
                      value={specialInstructions || ''}
                      onChange={(e) => onSetInstructions(dish._id, e.target.value)}
                      placeholder="Item instructions (e.g. No onions, extra spicy)"
                      className="w-full rounded border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs text-stone-800 placeholder:text-stone-400 focus:border-pine focus:bg-white focus:outline-none"
                    />
                  )}
                </li>
              ))}
              {cart.length === 0 && (
                <li className="px-3 py-4 text-center text-sm text-stone-500">Your order is empty.</li>
              )}
              {needsAddress && addressQuote?.withinRadius && (
                <li className="flex justify-between px-3 py-2 text-sm text-stone-700">
                  <span>Delivery fee ({addressQuote.distanceKm} km)</span>
                  <span>
                    {CURRENCY}
                    {deliveryFee}
                  </span>
                </li>
              )}
              {totalDiscount > 0 && (
                <li className="flex justify-between px-3 py-2 text-sm font-medium text-emerald-700">
                  <span>
                    Discount &amp; Rewards
                    {rewardQuote?.appliedPromo?.code ? ` (${rewardQuote.appliedPromo.code})` : ''}
                  </span>
                  <span>
                    −{CURRENCY}
                    {totalDiscount}
                  </span>
                </li>
              )}
              <li className="flex items-center justify-between bg-stone-50 px-3 py-2 text-sm font-semibold">
                <div className="flex items-center gap-3">
                  <span>Total{deliveryMode === 'recurring' && fulfillment === 'delivery' ? ' (per delivery)' : ''}</span>
                  {onClearCart && cart.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearCart}
                      className="text-xs font-medium text-stone-500 underline hover:text-red-700"
                    >
                      Clear cart
                    </button>
                  )}
                </div>
                <span>
                  {CURRENCY}
                  {grandTotal}
                </span>
              </li>
            </ul>

            {!(fulfillment === 'delivery' && deliveryMode === 'recurring') && (
              <CheckoutRewards
                restaurantId={restaurantId}
                subtotal={total}
                items={cart}
                deliveryFee={deliveryFee}
                value={rewards}
                onChange={setRewards}
                onQuote={setRewardQuote}
              />
            )}

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Fulfillment
              </legend>
              <div className="flex flex-wrap gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="fulfillment"
                    checked={fulfillment === 'delivery'}
                    onChange={() => setFulfillment('delivery')}
                  />
                  Delivery
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="fulfillment"
                    checked={fulfillment === 'takeaway'}
                    onChange={() => setFulfillment('takeaway')}
                  />
                  Takeaway
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="fulfillment"
                    checked={fulfillment === 'dine-in'}
                    onChange={() => setFulfillment('dine-in')}
                  />
                  Dine-in Pre-order
                </label>
              </div>
            </fieldset>

            {fulfillment === 'dine-in' && (
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-4">
                {reservations.length > 0 ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      Link to upcoming Chef&apos;s Chair table reservation (optional)
                    </label>
                    <select
                      value={reservationId}
                      onChange={(e) => setReservationId(e.target.value)}
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">No table linked yet (enter arrival note below)</option>
                      {reservations.map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.date} · {r.timeSlot || r.startTime}–{r.endTime} · Table{' '}
                          {r.tableNumber || r.tableLabel} ({r.status})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="text-xs text-stone-600">
                    Your dine-in pre-order will be prepared for your table arrival. Mention your preferred time or table in Order notes below.
                  </p>
                )}
              </div>
            )}

            {fulfillment === 'delivery' && (
              <div className="space-y-4 rounded-xl border border-stone-200 bg-stone-50 p-4">
                <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-stone-200 bg-white p-1 text-xs font-semibold">
                  {[
                    { id: 'asap', label: 'ASAP Delivery' },
                    { id: 'scheduled', label: 'Schedule for Later' },
                    { id: 'recurring', label: 'Recurring Delivery' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDeliveryMode(opt.id)}
                      className={`rounded-md px-2 py-2 transition ${
                        deliveryMode === opt.id
                          ? 'bg-pine text-white shadow-sm'
                          : 'text-stone-600 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {deliveryMode === 'asap' ? (
                  <div className="space-y-3">
                    {reservations.length > 0 && (
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700">
                          Deliver to my Chef&apos;s Chair seat (no delivery fee)
                        </label>
                        <select
                          value={reservationId}
                          onChange={(e) => setReservationId(e.target.value)}
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
                          aria-label="Chef's Chair booking"
                        >
                          <option value="">Deliver to address instead</option>
                          {reservations.map((r) => (
                            <option key={r._id} value={r._id}>
                              {r.date} · {r.timeSlot || r.startTime}–{r.endTime} · Table{' '}
                              {r.tableNumber || r.tableLabel} ({r.status})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {!reservationId && (
                      <DeliveryAddressChooser
                        restaurantId={restaurantId}
                        value={addressId}
                        onChange={handleAddressChange}
                      />
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {deliveryMode === 'recurring' && (
                      <div className="space-y-2">
                        <label className="block text-xs font-medium text-stone-700">Frequency</label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { id: 'daily', label: 'Daily' },
                            { id: 'weekdays', label: 'Weekdays (Mon–Fri)' },
                            { id: 'weekly_custom', label: 'Custom Days' },
                          ].map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setFrequency(f.id)}
                              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                                frequency === f.id
                                  ? 'border-pine bg-pine-soft text-pine-dark'
                                  : 'border-stone-300 bg-white text-stone-700'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        {frequency === 'weekly_custom' && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {WEEKDAYS.map((d) => {
                              const active = daysOfWeek.includes(d.value);
                              return (
                                <button
                                  key={d.value}
                                  type="button"
                                  onClick={() => toggleDay(d.value)}
                                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                                    active
                                      ? 'border-pine bg-pine text-white'
                                      : 'border-stone-300 bg-white text-stone-600'
                                  }`}
                                >
                                  {d.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="sched-date">
                          {deliveryMode === 'recurring' ? 'Start Date' : 'Delivery Date'}
                        </label>
                        <input
                          id="sched-date"
                          type="date"
                          min={today}
                          value={scheduledDate}
                          onChange={(e) => setScheduledDate(e.target.value)}
                          className="input"
                          required
                        />
                      </div>

                      {deliveryMode === 'recurring' && (
                        <div>
                          <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="rec-end-date">
                            End Date (max 30 deliveries)
                          </label>
                          <input
                            id="rec-end-date"
                            type="date"
                            min={scheduledDate || today}
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="input"
                            required
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="deliv-slot">
                        Delivery Time Slot
                      </label>
                      {slotsError ? (
                        <p className="text-xs text-red-700">{slotsError}</p>
                      ) : (
                        <select
                          id="deliv-slot"
                          value={selectedSlotStart}
                          onChange={(e) => setSelectedSlotStart(e.target.value)}
                          disabled={loadingSlots}
                          className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                          required
                        >
                          <option value="">
                            {loadingSlots ? 'Loading delivery slots…' : 'Select a delivery time slot'}
                          </option>
                          {availableSlots.map((slot) => (
                            <option
                              key={slot.slotStartTime}
                              value={slot.slotStartTime}
                              disabled={!slot.available}
                            >
                              {slot.label}{' '}
                              {slot.isPastOrTooSoon
                                ? '(Unavailable — prep buffer passed)'
                                : slot.isFull
                                ? '(Full)'
                                : `(${slot.remainingCapacity} ${slot.remainingCapacity === 1 ? 'slot' : 'slots'} left)`}
                            </option>
                          ))}
                        </select>
                      )}
                      {slotsData && (
                        <p className="mt-1 text-[11px] text-stone-500">
                          Prep buffer: {slotsData.prepTimeMinutes} mins · Cutoff to reschedule/cancel:{' '}
                          {slotsData.cutoffMinutesBeforeSlot} mins before slot
                        </p>
                      )}
                    </div>

                    {deliveryMode === 'recurring' && (
                      <p className="rounded-md bg-pine-soft px-3 py-1.5 text-xs font-medium text-pine-dark">
                        Preview: <strong>{recurringPreviewCount}</strong> individual deliveries will be
                        scheduled{selectedSlotStart ? ` at ${availableSlots.find((s) => s.slotStartTime === selectedSlotStart)?.label || selectedSlotStart}` : ''}.
                      </p>
                    )}

                    <DeliveryAddressChooser
                      restaurantId={restaurantId}
                      value={addressId}
                      onChange={handleAddressChange}
                    />

                    <div className="space-y-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs">
                          <span className="font-semibold text-stone-800">Google Calendar: </span>
                          {calendarStatus.connected ? (
                            <span className="font-medium text-emerald-700">
                              Connected {calendarStatus.email ? `(${calendarStatus.email})` : ''}
                            </span>
                          ) : (
                            <span className="text-stone-500">Not connected</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleConnectCalendar}
                          className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                        >
                          {calendarStatus.connected ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}
                        </button>
                      </div>
                      <p className="text-[11px] text-stone-500">
                        {calendarStatus.connected
                          ? 'Confirmed scheduled & recurring deliveries will auto-sync to your Google Calendar.'
                          : 'Connect Gmail to auto-sync confirmed deliveries (or use the Add-to-Calendar link in My Orders).'}
                      </p>
                    </div>
                    {calendarMsg && <p className="text-xs text-sky-800">{calendarMsg}</p>}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                className="input"
                placeholder="Your name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
                aria-label="Your name"
              />
              <input
                className="input"
                type="tel"
                placeholder="Phone (optional)"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                aria-label="Phone"
              />
            </div>
            <input
              className="input"
              type="email"
              placeholder="Email (for confirmation, QR & calendar sync)"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              required
              aria-label="Email"
            />
            <textarea
              className="input"
              rows={2}
              maxLength={300}
              placeholder="Notes for the kitchen (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              aria-label="Notes"
            />

            {error && (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || cart.length === 0 || (needsAddress && !addressQuote?.withinRadius)}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
              >
                {submitting
                  ? 'Placing…'
                  : fulfillment === 'delivery' && deliveryMode === 'recurring'
                  ? `Schedule ${recurringPreviewCount} Deliveries`
                  : fulfillment === 'delivery' && deliveryMode === 'scheduled'
                  ? 'Schedule Delivery'
                  : 'Place order'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

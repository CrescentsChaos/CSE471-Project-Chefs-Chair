import { useCallback, useEffect, useMemo, useState } from 'react';
import { CURRENCY } from '../constants';
import { menuApi } from '../api/menuApi';
import { fetchMyReservations, updateOrder } from '../api/reservationApi';
import DeliveryAddressChooser from './DeliveryAddressChooser.jsx';

// Modal allowing customers to edit a Pending order (dishes, quantities, per-item instructions, fulfillment, address, notes).
export default function EditOrderModal({ order, onClose, onSaved }) {
  const restaurantId = order.restaurant?._id || order.restaurant;
  const restaurantName = order.restaurant?.name || 'Restaurant';

  const [menu, setMenu] = useState(null);
  const [reservations, setReservations] = useState([]);
  const [items, setItems] = useState(() =>
    (order.items || []).map((i) => ({
      dishId: String(i.dish),
      name: i.name,
      price: Number(i.price),
      quantity: Number(i.quantity),
      specialInstructions: i.specialInstructions || '',
    }))
  );
  const [dishToAdd, setDishToAdd] = useState('');
  const [fulfillment, setFulfillment] = useState(
    order.fulfillment === 'pickup' ? 'takeaway' : order.fulfillment || 'delivery'
  );
  const [reservationId, setReservationId] = useState(
    order.reservation?._id || order.reservation || ''
  );
  const [addressId, setAddressId] = useState(order.addressId || '');
  const [addressQuote, setAddressQuote] = useState(null);
  const handleAddressChange = useCallback((id, quote) => {
    setAddressId(id);
    setAddressQuote(quote);
  }, []);
  const [notes, setNotes] = useState(order.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    menuApi.getPublicMenu(restaurantId).then(setMenu).catch(() => {});
    fetchMyReservations()
      .then((list) => {
        setReservations(
          list.filter(
            (r) =>
              ['Pending', 'Confirmed', 'CheckedIn', 'Checked-In'].includes(r.status) &&
              new Date(`${r.date}T${r.endTime}:00`).getTime() > Date.now()
          )
        );
      })
      .catch(() => {});
  }, [restaurantId]);

  const allDishes = useMemo(() => {
    if (!menu?.categories) return [];
    return menu.categories.flatMap((cat) => cat.dishes || []);
  }, [menu]);

  const addableDishes = useMemo(
    () => allDishes.filter((d) => !items.some((i) => i.dishId === String(d._id))),
    [allDishes, items]
  );

  const setItemQty = (dishId, nextQty) => {
    const qty = Number(nextQty);
    if (Number.isNaN(qty) || qty <= 0) {
      setItems((prev) => prev.filter((i) => i.dishId !== dishId));
      return;
    }
    setItems((prev) =>
      prev.map((i) =>
        i.dishId === dishId ? { ...i, quantity: Math.min(20, Math.floor(qty)) } : i
      )
    );
  };

  const setItemInstructions = (dishId, text) => {
    setItems((prev) =>
      prev.map((i) =>
        i.dishId === dishId
          ? { ...i, specialInstructions: String(text || '').slice(0, 200) }
          : i
      )
    );
  };

  const handleAddDish = () => {
    if (!dishToAdd) return;
    const found = allDishes.find((d) => String(d._id) === dishToAdd);
    if (!found) return;
    setItems((prev) => [
      ...prev,
      {
        dishId: String(found._id),
        name: found.name,
        price: found.price,
        quantity: 1,
        specialInstructions: '',
      },
    ]);
    setDishToAdd('');
  };

  const isScheduled = order.deliveryType === 'scheduled';
  const needsSeatDropdown =
    fulfillment === 'dine-in' || (fulfillment === 'delivery' && !isScheduled && reservations.length > 0);
  const needsAddress =
    fulfillment === 'delivery' && (isScheduled || !reservationId);

  const subtotal =
    Math.round(items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;
  const deliveryFee = needsAddress && addressQuote?.withinRadius
    ? addressQuote.deliveryFee
    : needsAddress && order.deliveryFee
    ? order.deliveryFee
    : 0;
  const grandTotal = Math.round((subtotal + deliveryFee) * 100) / 100;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (items.length === 0) return setError('Your order needs at least one dish.');
    if (needsAddress && !addressId && !order.deliveryAddress) {
      return setError('Choose a saved delivery address inside the delivery area.');
    }
    if (needsAddress && addressId && addressQuote && !addressQuote.withinRadius) {
      return setError('Selected delivery address is outside this restaurant delivery area.');
    }

    setSaving(true);
    try {
      await updateOrder(order._id, {
        items: items.map((i) => ({
          dishId: i.dishId,
          quantity: i.quantity,
          specialInstructions: i.specialInstructions.trim(),
        })),
        fulfillment,
        reservationId:
          (fulfillment === 'dine-in' || (fulfillment === 'delivery' && !isScheduled)) && reservationId
            ? reservationId
            : null,
        addressId: needsAddress && addressId ? addressId : undefined,
        notes: notes.trim(),
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 p-4 text-stone-900"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        className="my-6 w-full max-w-xl space-y-5 rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-stone-200 pb-3">
          <div>
            <h2 className="font-display text-2xl">Edit Pending Order</h2>
            <p className="text-xs text-stone-500">{restaurantName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit order modal"
            className="rounded-md border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Dishes &amp; Special Instructions
            </span>
            <span className="text-xs text-stone-500">
              Subtotal: {CURRENCY}
              {subtotal}
            </span>
          </div>

          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
            {items.map((item) => (
              <li key={item.dishId} className="space-y-2 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 font-medium text-stone-900">{item.name}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setItemQty(item.dishId, item.quantity - 1)}
                      className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={item.quantity}
                      onChange={(e) => setItemQty(item.dishId, e.target.value)}
                      className="w-12 rounded border border-stone-300 px-1.5 py-1 text-center text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setItemQty(item.dishId, item.quantity + 1)}
                      className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemQty(item.dishId, 0)}
                      className="ml-1 text-xs font-medium text-red-700 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  <span className="w-16 text-right font-medium text-stone-700">
                    {CURRENCY}
                    {Math.round(item.price * item.quantity * 100) / 100}
                  </span>
                </div>
                <input
                  type="text"
                  maxLength={200}
                  value={item.specialInstructions}
                  onChange={(e) => setItemInstructions(item.dishId, e.target.value)}
                  placeholder="Special instructions (e.g. No onions, extra spicy)"
                  className="w-full rounded border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs focus:border-pine focus:bg-white focus:outline-none"
                />
              </li>
            ))}
            {items.length === 0 && (
              <li className="p-4 text-center text-sm text-stone-500">
                No dishes selected. Add one below before saving.
              </li>
            )}
          </ul>

          {addableDishes.length > 0 && (
            <div className="flex gap-2 pt-1">
              <select
                value={dishToAdd}
                onChange={(e) => setDishToAdd(e.target.value)}
                className="flex-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm"
              >
                <option value="">Add another dish from menu…</option>
                {addableDishes.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name} ({CURRENCY}
                    {d.price})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddDish}
                disabled={!dishToAdd}
                className="rounded-md border border-pine bg-white px-3 py-1.5 text-xs font-semibold text-pine hover:bg-pine-soft disabled:opacity-50"
              >
                Add Dish
              </button>
            </div>
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Fulfillment
          </legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {[
              { id: 'delivery', label: 'Delivery' },
              { id: 'takeaway', label: 'Takeaway' },
              { id: 'dine-in', label: 'Dine-in Pre-order' },
            ].map((opt) => (
              <label key={opt.id} className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="edit-fulfillment"
                  checked={fulfillment === opt.id}
                  disabled={isScheduled && opt.id !== 'delivery'}
                  onChange={() => setFulfillment(opt.id)}
                />
                {opt.label}
              </label>
            ))}
          </div>
          {isScheduled && (
            <p className="text-xs text-stone-500">
              Scheduled slot: {order.scheduledDate} ({order.scheduledTimeSlot}). Use Reschedule on the order card to change date or time slot.
            </p>
          )}
        </fieldset>

        {needsSeatDropdown && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              {fulfillment === 'dine-in'
                ? "Link Chef's Chair reservation (optional)"
                : "Deliver to my Chef's Chair seat (optional)"}
            </label>
            <select
              value={reservationId}
              onChange={(e) => setReservationId(e.target.value)}
              className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">
                {fulfillment === 'dine-in' ? 'No reservation linked' : 'Deliver to saved address'}
              </option>
              {reservations.map((r) => (
                <option key={r._id} value={r._id}>
                  {r.date} · {r.timeSlot || r.startTime}–{r.endTime} · Table{' '}
                  {r.tableNumber || r.tableLabel} ({r.status})
                </option>
              ))}
            </select>
          </div>
        )}

        {needsAddress && (
          <DeliveryAddressChooser
            restaurantId={restaurantId}
            value={addressId}
            onChange={handleAddressChange}
          />
        )}

        <div>
          <label htmlFor="edit-order-notes" className="mb-1 block text-xs font-medium text-stone-700">
            Overall Order Notes
          </label>
          <textarea
            id="edit-order-notes"
            rows={2}
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="input"
            placeholder="Allergies, gate code, arrival note…"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm font-semibold">
          <span>Updated Total{deliveryFee ? ` (incl. ${CURRENCY}${deliveryFee} delivery)` : ''}</span>
          <span>
            {CURRENCY}
            {grandTotal}
          </span>
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
          >
            Discard
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}

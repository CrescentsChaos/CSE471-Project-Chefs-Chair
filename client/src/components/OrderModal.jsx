import { useEffect, useMemo, useState } from 'react';
import { CURRENCY } from '../constants';
import { createOrder, fetchMyReservations, loadProfile, saveProfile } from '../api/reservationApi';

// Review the cart and place an order with one partner restaurant.
// Delivery goes to a Chef's Table booking; pickup is collected at the restaurant.
export default function OrderModal({ restaurantId, restaurantName, cart, onChangeQty, onClose, onPlaced, onViewOrders }) {
  const profile = useMemo(() => loadProfile(), []);
  const [fulfillment, setFulfillment] = useState('delivery');
  const [reservations, setReservations] = useState([]);
  const [reservationId, setReservationId] = useState('');
  const [customerName, setCustomerName] = useState(profile.name);
  const [customerEmail, setCustomerEmail] = useState(profile.email);
  const [customerPhone, setCustomerPhone] = useState(profile.phone);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState(null);

  // Bookings the food can be delivered to: active and not yet finished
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
      .catch((e) => setError(e.message));
  }, []);

  const total = cart.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (cart.length === 0) return setError('Your order is empty.');
    if (fulfillment === 'delivery' && !reservationId) {
      return setError("Delivery needs a seat at Chef's Table. Book one or choose pickup.");
    }
    if (!customerName.trim()) return setError('Please enter your name.');
    if (!/^\S+@\S+\.\S+$/.test(customerEmail.trim())) return setError('Please enter a valid email address.');

    setSubmitting(true);
    try {
      saveProfile({ name: customerName.trim(), email: customerEmail.trim(), phone: customerPhone.trim() });
      const order = await createOrder({
        restaurantId,
        fulfillment,
        reservationId: fulfillment === 'delivery' ? reservationId : undefined,
        items: cart.map((i) => ({ dishId: i.dish._id, quantity: i.quantity })),
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim(),
        notes: notes.trim(),
      });
      setPlaced(order);
      onPlaced(order);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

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
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md border border-stone-300 px-2.5 py-1 text-sm text-stone-600 hover:bg-stone-100">
            ✕
          </button>
        </div>

        {placed ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
              <h3 className="font-display text-xl">Order placed</h3>
              <p className="mt-2 text-sm">
                Total {CURRENCY}{placed.total}. You get a QR code once the restaurant confirms it.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { onClose(); onViewOrders(); }} className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100">
                Go to My Orders
              </button>
              <button type="button" onClick={onClose} className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark">
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-5">
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
              {cart.map(({ dish, quantity }) => (
                <li key={dish._id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{dish.name}</span>
                  <span className="flex items-center gap-2">
                    <button type="button" aria-label={`Fewer ${dish.name}`} onClick={() => onChangeQty(dish._id, -1)} className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100">−</button>
                    <span className="w-5 text-center">{quantity}</span>
                    <button type="button" aria-label={`More ${dish.name}`} onClick={() => onChangeQty(dish._id, 1)} className="h-7 w-7 rounded border border-stone-300 hover:bg-stone-100">+</button>
                  </span>
                  <span className="w-20 text-right text-stone-700">{CURRENCY}{dish.price * quantity}</span>
                </li>
              ))}
              {cart.length === 0 && <li className="px-3 py-4 text-center text-sm text-stone-500">Your order is empty.</li>}
              <li className="flex justify-between bg-stone-50 px-3 py-2 text-sm font-semibold">
                <span>Total</span>
                <span>{CURRENCY}{total}</span>
              </li>
            </ul>

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-stone-500">Receive</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="fulfillment" checked={fulfillment === 'delivery'} onChange={() => setFulfillment('delivery')} />
                Deliver to my seat at Chef&apos;s Table
              </label>
              {fulfillment === 'delivery' &&
                (reservations.length > 0 ? (
                  <select value={reservationId} onChange={(e) => setReservationId(e.target.value)} className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" aria-label="Chef's Table booking">
                    {reservations.map((r) => (
                      <option key={r._id} value={r._id}>
                        {r.date} · {r.timeSlot || r.startTime}–{r.endTime} · Table{' '}
                        {r.tableNumber || r.tableLabel} ({r.status})
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    No upcoming seat. Book one or choose pickup.
                  </p>
                ))}
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="fulfillment" checked={fulfillment === 'pickup'} onChange={() => setFulfillment('pickup')} />
                I&apos;ll pick it up at the restaurant
              </label>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <input className="input" placeholder="Your name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required aria-label="Your name" />
              <input className="input" type="tel" placeholder="Phone (optional)" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} aria-label="Phone" />
            </div>
            <input className="input" type="email" placeholder="Email (for the confirmation and QR code)" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} required aria-label="Email" />
            <textarea className="input" rows={2} maxLength={300} placeholder="Notes for the kitchen (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes" />

            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
              <button type="button" onClick={onClose} className="rounded-md border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100">Cancel</button>
              <button type="submit" disabled={submitting || cart.length === 0} className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50">
                {submitting ? 'Placing…' : 'Place order'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

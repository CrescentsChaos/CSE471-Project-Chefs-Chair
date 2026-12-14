import { useCallback, useEffect, useState } from 'react';
import { RESERVATION_STATUS_STYLES } from '../constants';
import {
  cancelReservation,
  confirmWaitlistOffer,
  fetchMyReservations,
  fetchMyWaitlist,
  getDevCustomer,
  leaveWaitlist,
  setDevCustomer,
} from '../api/reservationApi';
import TableReservationModal from '../components/TableReservationModal.jsx';
import QrCard from '../components/QrCard.jsx';
import ReviewButton from '../reviews/ReviewButton.jsx';
import { loadAuthSession } from '../utils/authStorage';

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const CUTOFF_MESSAGE = 'Cannot modify within 2 hours of reservation';

function isWithinCutoff(reservation, nowMs) {
  const startMs = new Date(`${reservation.date}T${reservation.timeSlot}:00`).getTime();
  if (Number.isNaN(startMs)) return true;
  return startMs - nowMs < TWO_HOURS_MS;
}

function isUpcomingReservation(reservation, nowMs) {
  if (['Cancelled', 'Declined', 'Completed', 'NoShow'].includes(reservation.status)) {
    return false;
  }
  const startMs = new Date(`${reservation.date}T${reservation.timeSlot}:00`).getTime();
  return !Number.isNaN(startMs) && startMs >= nowMs;
}

export default function CustomerReservationsPage({ onOpenReserveModal, weatherRestaurantId = null }) {
  const [reservations, setReservations] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null); // { type: 'ok' | 'error', text }
  const [editingReservation, setEditingReservation] = useState(null);
  const [customerIdInput, setCustomerIdInput] = useState(getDevCustomer().id);
  const [nowMs, setNowMs] = useState(Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, queue] = await Promise.all([
        fetchMyReservations(),
        fetchMyWaitlist().catch(() => []),
      ]);
      setReservations(data);
      setWaitlist(queue);
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshQuietly = useCallback(() => {
    Promise.all([fetchMyReservations(), fetchMyWaitlist().catch(() => [])])
      .then(([data, queue]) => {
        setReservations(data);
        setWaitlist(queue);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const clock = setInterval(() => setNowMs(Date.now()), 1000);
    const poll = setInterval(refreshQuietly, 15000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [load, refreshQuietly]);

  const handleConfirmOffer = async (entry) => {
    try {
      await confirmWaitlistOffer(entry._id);
      setNotice({ type: 'ok', text: 'Table confirmed.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
    await load();
  };

  const handleLeaveWaitlist = async (entry) => {
    if (!window.confirm(`Leave the waitlist for ${entry.date} at ${entry.startTime}?`)) return;
    try {
      await leaveWaitlist(entry._id);
      setNotice({ type: 'ok', text: 'You left the waitlist.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
    await load();
  };

  const handleSwitchCustomer = (e) => {
    e.preventDefault();
    if (!customerIdInput.trim()) return;
    setDevCustomer(customerIdInput.trim());
    setNotice(null);
    load();
  };

  const handleCancel = async (reservation) => {
    const venue = reservation.venueName || "Chef's Chair";
    if (
      !window.confirm(
        `Cancel your reservation at ${venue} on ${reservation.date} at ${reservation.timeSlot}?`
      )
    ) {
      return;
    }

    try {
      await cancelReservation(reservation._id);
      setNotice({ type: 'ok', text: 'Reservation cancelled.' });
      await load();
    } catch (err) {
      setNotice({ type: 'error', text: err.message });
    }
  };

  const upcoming = reservations.filter((r) => isUpcomingReservation(r, nowMs));
  const past = reservations.filter((r) => !isUpcomingReservation(r, nowMs));

  const renderCard = (r) => {
    const canModifyOrCancel = ['Pending', 'Confirmed'].includes(r.status);
    const blockedByCutoff = canModifyOrCancel && isWithinCutoff(r, nowMs);
    const badgeClass =
      RESERVATION_STATUS_STYLES[r.status] || 'bg-stone-100 text-stone-700 border-stone-200';

    return (
      <article
        key={r._id}
        className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-lg text-stone-900">
              {r.venueName || "Chef's Chair"}
            </h3>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
            >
              {r.status}
            </span>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm text-stone-700">
            <span>
              <strong>Date:</strong> {r.date}
            </span>
            <span>
              <strong>Time:</strong> {r.timeSlot} – {r.endTime}
            </span>
            <span>
              <strong>Party:</strong> {r.partySize} {r.partySize === 1 ? 'guest' : 'guests'}
            </span>
            <span className="capitalize">
              <strong>Seating:</strong> {r.seatingArea} · Table {r.tableNumber}
            </span>
          </div>

          {r.specialRequests && (
            <p className="text-xs text-stone-600">
              <strong>Notes:</strong> {r.specialRequests}
            </p>
          )}

          {blockedByCutoff && (
            <p className="text-xs font-medium text-amber-700">{CUTOFF_MESSAGE}</p>
          )}

          {r.status === 'Confirmed' && r.qr && (
            <div className="pt-2">
              <QrCard qr={r.qr} title="Your check-in code" />
            </div>
          )}
          {r.status === 'CheckedIn' && (
            <p className="pt-1 text-xs font-medium text-sky-700">Checked in. Enjoy your meal!</p>
          )}
        </div>

        {canModifyOrCancel && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <button
              type="button"
              disabled={blockedByCutoff}
              title={blockedByCutoff ? CUTOFF_MESSAGE : 'Modify date, time, or party size'}
              onClick={() => setEditingReservation(r)}
              className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Modify
            </button>
            <button
              type="button"
              title="Cancel this reservation"
              onClick={() => handleCancel(r)}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              Cancel
            </button>
          </div>
        )}

        {r.status === 'Completed' && weatherRestaurantId && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <ReviewButton restaurantId={weatherRestaurantId} label="Rate & Review" />
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 text-stone-900">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-stone-900">
            My Reservations · Chef&apos;s Chair
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Track your upcoming and past Chef&apos;s Chair table bookings. You can cancel any
            time (people on the waitlist are notified right away). Modifications are allowed up to 2
            hours before start time.
          </p>
        </div>

        {!loadAuthSession().user && (
          <form onSubmit={handleSwitchCustomer} className="flex items-center gap-2">
            <label htmlFor="dev-customer-id" className="text-xs font-medium text-stone-500">
              Dev Customer ID:
            </label>
            <input
              id="dev-customer-id"
              type="text"
              value={customerIdInput}
              onChange={(e) => setCustomerIdInput(e.target.value)}
              className="w-36 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-900"
            />
            <button
              type="submit"
              className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              Switch
            </button>
          </form>
        )}
      </div>

      {notice && (
        <p
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-sm ${
            notice.type === 'error'
              ? 'bg-red-50 text-red-700'
              : 'bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.text}
        </p>
      )}

      {waitlist.some((w) => ['Waiting', 'Offered'].includes(w.status)) && (
        <section className="space-y-3">
          <h2 className="font-display text-xl text-stone-900">Waitlist</h2>
          {waitlist
            .filter((w) => ['Waiting', 'Offered'].includes(w.status))
            .map((w) => {
              const remaining = w.offerExpiresAt ? new Date(w.offerExpiresAt).getTime() - nowMs : 0;
              const offered = w.status === 'Offered';
              return (
                <article
                  key={w._id}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-5 sm:flex-row sm:items-center ${
                    offered ? 'border-emerald-300 bg-emerald-50' : 'border-amber-200 bg-amber-50'
                  }`}
                >
                  <div className="space-y-1 text-sm text-stone-800">
                    <h3 className="font-display text-lg text-stone-900">
                      {offered
                        ? `Table ${w.offeredTableLabel} is held for you`
                        : `Queue position #${w.position}`}
                    </h3>
                    <p>
                      {w.restaurant?.name || "Chef's Chair"} · {w.date} at {w.startTime} ·{' '}
                      {w.partySize} {w.partySize === 1 ? 'guest' : 'guests'}
                      {w.seatingPreference !== 'any' ? ` · ${w.seatingPreference}` : ''}
                    </p>
                    {offered ? (
                      <p className="font-medium text-emerald-800">
                        {remaining > 0
                          ? `Confirm within ${formatCountdown(remaining)}`
                          : 'Offer expired'}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {offered && remaining > 0 && (
                      <button
                        type="button"
                        onClick={() => handleConfirmOffer(w)}
                        className="rounded-md bg-pine px-3 py-1.5 text-sm font-semibold text-white hover:bg-pine-dark"
                      >
                        Confirm table
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleLeaveWaitlist(w)}
                      className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
                    >
                      {offered ? 'No thanks' : 'Leave waitlist'}
                    </button>
                  </div>
                </article>
              );
            })}
        </section>
      )}

      {loading ? (
        <p className="text-sm text-stone-500">Loading your reservations…</p>
      ) : reservations.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <h2 className="font-display text-xl text-stone-900">No reservations yet</h2>
          <p className="mt-1 text-sm text-stone-600">
            Reserve a table directly at Chef&apos;s Chair to dine with us.
          </p>
          {onOpenReserveModal && (
            <button
              type="button"
              onClick={onOpenReserveModal}
              className="mt-4 rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
            >
              Reserve a Table
            </button>
          )}
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="font-display text-xl text-stone-900">
              Upcoming ({upcoming.length})
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-stone-500">No upcoming reservations.</p>
            ) : (
              <div className="space-y-3">{upcoming.map(renderCard)}</div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl text-stone-900">
              Past & Closed ({past.length})
            </h2>
            {past.length === 0 ? (
              <p className="text-sm text-stone-500">No past or closed reservations.</p>
            ) : (
              <div className="space-y-3">{past.map(renderCard)}</div>
            )}
          </section>
        </>
      )}

      {editingReservation && (
        <TableReservationModal
          reservation={editingReservation}
          weatherRestaurantId={weatherRestaurantId}
          onClose={() => setEditingReservation(null)}
          onSuccess={() => {
            setNotice({ type: 'ok', text: 'Reservation updated.' });
            load();
          }}
        />
      )}
    </div>
  );
}

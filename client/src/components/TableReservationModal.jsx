import { useEffect, useMemo, useState } from 'react';
import { SEATING_AREAS } from '../constants';
import {
  createReservation,
  fetchAvailability,
  joinWaitlist,
  loadProfile,
  modifyReservation,
  saveProfile,
} from '../api/reservationApi';
import WeatherBanner from '../weather/WeatherBanner.jsx'; // Weather feature

// Local calendar YYYY-MM-DD (avoids UTC day-shift around midnight)
function getTodayLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function TableReservationModal({
  restaurant,
  reservation = null, // When provided, modal acts in Modify mode
  onClose,
  onSuccess,
  onViewMyReservations,
}) {
  const isModify = Boolean(reservation);
  const today = useMemo(() => getTodayLocal(), []);

  const [date, setDate] = useState(reservation?.date || today);
  const [partySize, setPartySize] = useState(reservation?.partySize || 2);
  const [seatingPreference, setSeatingPreference] = useState(
    reservation?.seatingPreference || 'indoor'
  );

  const [availability, setAvailability] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');

  const [selectedStartTime, setSelectedStartTime] = useState(reservation?.startTime || '');
  const [selectedTableId, setSelectedTableId] = useState(reservation?.tableId || '');

  const profile = useMemo(() => loadProfile(), []);
  const [customerName, setCustomerName] = useState(reservation?.customerName || profile.name);
  const [customerEmail, setCustomerEmail] = useState(reservation?.customerEmail || profile.email);
  const [customerPhone, setCustomerPhone] = useState(reservation?.customerPhone || profile.phone);
  const [selectedFullSlot, setSelectedFullSlot] = useState(''); // a fully booked start time the customer wants to queue for
  const [waitlistEntry, setWaitlistEntry] = useState(null);
  const [specialRequests, setSpecialRequests] = useState(reservation?.specialRequests || '');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState(null);

  const restaurantId = restaurant?._id || reservation?.restaurant?._id || reservation?.restaurant;
  const restaurantName = restaurant?.name || reservation?.restaurant?.name || 'Restaurant';

  // Query live availability whenever date, partySize, or seatingPreference changes
  useEffect(() => {
    if (!restaurantId || !date || !partySize) return;
    let cancelled = false;

    setLoadingSlots(true);
    setSlotsError('');
    setSelectedFullSlot('');

    fetchAvailability({
      restaurantId,
      date,
      partySize,
      seatingPreference,
    })
      .then((data) => {
        if (cancelled) return;
        setAvailability(data);

        const slots = data.availableSlots || [];
        const stillValidSlot = slots.find((s) => s.startTime === selectedStartTime);

        if (stillValidSlot) {
          const tableStillFree = stillValidSlot.availableTables.some(
            (t) => String(t._id) === String(selectedTableId)
          );
          if (!tableStillFree) {
            setSelectedTableId(stillValidSlot.availableTables[0]?._id || '');
          }
        } else if (
          isModify &&
          date === reservation.date &&
          selectedStartTime === reservation.startTime
        ) {
          // Keep existing reservation slot selected if user hasn't changed date/time yet
        } else if (slots.length > 0) {
          setSelectedStartTime(slots[0].startTime);
          setSelectedTableId(slots[0].availableTables[0]?._id || '');
        } else {
          setSelectedStartTime('');
          setSelectedTableId('');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setAvailability(null);
        setSlotsError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });

    return () => {
      cancelled = true;
    };
    // Intentionally exclude selectedStartTime/selectedTableId to avoid re-fetching on pill click
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId, date, partySize, seatingPreference]);

  const availableSlots = availability?.availableSlots || [];
  const fullSlots = isModify ? [] : availability?.fullSlots || [];
  const activeSlot = availableSlots.find((s) => s.startTime === selectedStartTime);
  const matchingTables = activeSlot?.availableTables || [];

  // Weather feature: which seating area is the customer about to sit in?
  const chosenTable = matchingTables.find((t) => String(t._id) === String(selectedTableId));
  const weatherArea = chosenTable?.seatingArea || seatingPreference;

  const isKeepingCurrentSlotInModify =
    isModify &&
    date === reservation.date &&
    selectedStartTime === reservation.startTime;

  const handleSelectFullSlot = (slot) => {
    setSelectedFullSlot(slot.startTime);
    setSelectedStartTime('');
    setSelectedTableId('');
    setSubmitError('');
  };

  const handleSelectSlot = (slot) => {
    setSelectedFullSlot('');
    setSelectedStartTime(slot.startTime);
    setSelectedTableId(slot.availableTables[0]?._id || '');
    setSubmitError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    if (!selectedStartTime && !selectedFullSlot) {
      setSubmitError('Please select a time slot.');
      return;
    }
    if (!customerName.trim()) {
      setSubmitError('Please enter guest name.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(customerEmail.trim())) {
      setSubmitError('Please enter a valid email address.');
      return;
    }

    const payload = {
      date,
      startTime: selectedFullSlot || selectedStartTime,
      partySize: Number(partySize),
      seatingPreference,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerPhone: customerPhone.trim(),
      specialRequests: specialRequests.trim(),
    };

    if (selectedTableId && !selectedFullSlot) {
      payload.tableId = selectedTableId;
    }

    setSubmitting(true);
    try {
      saveProfile({ name: payload.customerName, email: payload.customerEmail, phone: payload.customerPhone });
      if (selectedFullSlot) {
        setWaitlistEntry(await joinWaitlist({ restaurantId, ...payload }));
        return;
      }
      const saved = isModify
        ? await modifyReservation(reservation._id, payload)
        : await createReservation({ restaurantId, ...payload });
      setConfirmedBooking(saved);
      if (onSuccess) onSuccess(saved);
    } catch (err) {
      setSubmitError(err.message);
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
      <div className="my-6 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div>
            <h2 className="font-display text-2xl text-stone-900">
              {isModify ? 'Modify Reservation' : `Reserve a Seat · ${restaurantName}`}
            </h2>
            <p className="mt-0.5 text-sm text-stone-500">
              {availability?.openingHours
                ? `Open ${availability.openingHours.open} – ${availability.openingHours.close} (${availability.slotDurationMinutes}-min dining slots)`
                : 'Choose your date, party size, seating preference, and time slot.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm font-medium text-stone-600 hover:bg-stone-100"
          >
            ✕
          </button>
        </div>

        {waitlistEntry ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">Waitlist</p>
              <h3 className="mt-1 font-display text-xl">
                {waitlistEntry.position === 1 ? "You're first in line" : `Queue position #${waitlistEntry.position}`}
              </h3>
              <p className="mt-2 text-sm">
                {waitlistEntry.date} at {waitlistEntry.startTime} · {waitlistEntry.partySize}{' '}
                {waitlistEntry.partySize === 1 ? 'guest' : 'guests'}.{' '}
                {waitlistEntry.status === 'Offered'
                  ? `A table is held for you. Confirm it in My Reservations within ${waitlistEntry.offerMinutes} minutes.`
                  : `We'll notify you if a table opens. You then have ${waitlistEntry.offerMinutes} minutes to confirm.`}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {onViewMyReservations && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewMyReservations();
                  }}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Go to My Reservations
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark"
              >
                Done
              </button>
            </div>
          </div>
        ) : confirmedBooking ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                {isModify ? 'Reservation Updated' : 'Reservation Requested'}
              </p>
              <h3 className="mt-1 font-display text-xl">
                {restaurantName} — Table {confirmedBooking.tableLabel}
              </h3>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-emerald-700">Date</dt>
                  <dd className="font-semibold">{confirmedBooking.date}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Time</dt>
                  <dd className="font-semibold">
                    {confirmedBooking.startTime} – {confirmedBooking.endTime}
                  </dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Party</dt>
                  <dd className="font-semibold">{confirmedBooking.partySize} guests</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Status</dt>
                  <dd className="font-semibold">{confirmedBooking.status}</dd>
                </div>
              </dl>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {onViewMyReservations && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewMyReservations();
                  }}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Go to My Reservations
                </button>
              )}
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
          <form onSubmit={handleSubmit} className="mt-5 space-y-6">
            {/* Step 1: Date, Party Size & Seating Preference */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                1. Party Details & Seating
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-date">
                    Date
                  </label>
                  <input
                    id="res-date"
                    type="date"
                    min={today}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-party">
                    Party Size
                  </label>
                  <select
                    id="res-party"
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20].map((n) => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? 'Guest' : 'Guests'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-area">
                    Seating Preference
                  </label>
                  <select
                    id="res-area"
                    value={seatingPreference}
                    onChange={(e) => setSeatingPreference(e.target.value)}
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                  >
                    {SEATING_AREAS.map((area) => (
                      <option key={area.value} value={area.value}>
                        {area.label}
                      </option>
                    ))}
                    <option value="any">Any Available Area</option>
                  </select>
                </div>
              </div>
            </section>

            {/* Step 2: Time Slots & Matching Tables */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                  2. Available Time Slots & Tables
                </h3>
                {loadingSlots && <span className="text-xs text-stone-500">Checking availability…</span>}
              </div>

              {slotsError && (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {slotsError}
                </p>
              )}

              {isKeepingCurrentSlotInModify && (
                <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                  Current booking: <strong>{reservation.date}</strong> at{' '}
                  <strong>
                    {reservation.startTime} – {reservation.endTime}
                  </strong>{' '}
                  (Table {reservation.tableLabel}). You can keep this time or pick a new slot below.
                </p>
              )}

              {!loadingSlots && !slotsError && availableSlots.length === 0 && fullSlots.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                  No tables match a party of {partySize} in{' '}
                  {seatingPreference === 'any' ? 'any seating area' : seatingPreference} on {date}.
                  Try a different seating preference, party size, or date (or ensure the owner has
                  configured tables for this restaurant).
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {availableSlots.map((slot) => {
                      const active = selectedStartTime === slot.startTime;
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          onClick={() => handleSelectSlot(slot)}
                          className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                            active
                              ? 'border-pine bg-pine text-white shadow-sm'
                              : 'border-stone-300 bg-white text-stone-700 hover:border-pine hover:bg-pine-soft'
                          }`}
                        >
                          {slot.startTime}
                        </button>
                      );
                    })}
                  </div>

                  {fullSlots.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-stone-600">Fully booked. Join the waitlist:</p>
                      <div className="flex flex-wrap gap-2">
                        {fullSlots.map((slot) => {
                          const active = selectedFullSlot === slot.startTime;
                          return (
                            <button
                              key={slot.startTime}
                              type="button"
                              onClick={() => handleSelectFullSlot(slot)}
                              className={`rounded-full border border-dashed px-3.5 py-1.5 text-sm font-medium transition ${
                                active
                                  ? 'border-amber-600 bg-amber-100 text-amber-900'
                                  : 'border-stone-300 bg-white text-stone-500 hover:border-amber-500'
                              }`}
                            >
                              {slot.startTime} · Full
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeSlot && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-stone-600">
                        Matching tables for {activeSlot.startTime} – {activeSlot.endTime}:
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {matchingTables.map((t) => {
                          const chosen = String(selectedTableId) === String(t._id);
                          return (
                            <button
                              key={t._id}
                              type="button"
                              onClick={() => setSelectedTableId(t._id)}
                              className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition ${
                                chosen
                                  ? 'border-pine bg-pine-soft ring-1 ring-pine'
                                  : 'border-stone-200 bg-white hover:border-stone-400'
                              }`}
                            >
                              <span className="text-sm font-semibold text-stone-900">
                                Table {t.label}
                              </span>
                              <span className="text-xs capitalize text-stone-600">
                                {t.seatingArea} · Up to {t.capacity} seats
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Weather feature: forecast + rain warning for outdoor / rooftop seats */}
              <WeatherBanner
                restaurantId={restaurantId}
                date={date}
                time={selectedFullSlot || selectedStartTime}
                seatingArea={weatherArea}
                onChooseIndoor={() => setSeatingPreference('indoor')}
              />
            </section>

            {/* Step 3: Guest Details */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                3. Guest Details
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-name">
                    Guest Name
                  </label>
                  <input
                    id="res-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full name"
                    required
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-phone">
                    Phone Number
                  </label>
                  <input
                    id="res-phone"
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="017..."
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-email">
                  Email
                </label>
                <input
                  id="res-email"
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-requests">
                  Special Requests (optional)
                </label>
                <textarea
                  id="res-requests"
                  rows={2}
                  maxLength={300}
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  placeholder="Anniversary setup, high chair, allergy note..."
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine"
                />
              </div>
            </section>

            {submitError && (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {submitError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (!selectedStartTime && !selectedFullSlot)}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? 'Saving…'
                  : isModify
                  ? 'Save Changes'
                  : selectedFullSlot
                  ? 'Join Waitlist'
                  : 'Confirm Reservation'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

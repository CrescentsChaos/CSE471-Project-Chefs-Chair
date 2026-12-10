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

// Format 24-hour "HH:mm" into readable 12-hour time like "12:00 PM"
function formatTime12h(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${period}`;
}

export default function TableReservationModal({
  reservation = null, // When provided, modal acts in Modify mode
  weatherRestaurantId = null, // Optional central restaurant ID for WeatherBanner lookup
  onClose,
  onSuccess,
  onViewMyReservations,
}) {
  const isModify = Boolean(reservation);
  const today = useMemo(() => getTodayLocal(), []);
  const profile = useMemo(() => loadProfile(), []);

  const [date, setDate] = useState(reservation?.date || today);
  const [partySize, setPartySize] = useState(reservation?.partySize || 2);
  const [seatingArea, setSeatingArea] = useState(reservation?.seatingArea || 'indoor');

  const [availability, setAvailability] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');

  const [selectedTimeSlot, setSelectedTimeSlot] = useState(reservation?.timeSlot || '');
  const [selectedTableNumber, setSelectedTableNumber] = useState(reservation?.tableNumber || '');

  const [customerName, setCustomerName] = useState(reservation?.customerName || profile.name || '');
  const [customerEmail, setCustomerEmail] = useState(
    reservation?.customerEmail || profile.email || ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    reservation?.customerPhone || profile.phone || ''
  );
  const [specialRequests, setSpecialRequests] = useState(reservation?.specialRequests || '');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [joinedEntry, setJoinedEntry] = useState(null); // set after joining the waitlist

  const venueName = availability?.venueName || reservation?.venueName || "Chef's Chair";

  // Query live availability across Chef's Chair whenever date, partySize, or seatingArea changes
  useEffect(() => {
    if (!date || !partySize) return;
    let cancelled = false;

    setLoadingSlots(true);
    setSlotsError('');

    fetchAvailability({ date, partySize, seatingArea })
      .then((data) => {
        if (cancelled) return;
        setAvailability(data);

        const slots = (data.availableSlots || []).filter(
          (s) => Array.isArray(s.availableTables) && s.availableTables.length > 0
        );
        const stillValidSlot = slots.find((s) => s.timeSlot === selectedTimeSlot);

        if (stillValidSlot) {
          const tableStillFree = stillValidSlot.availableTables.some(
            (t) => t.tableNumber === selectedTableNumber
          );
          if (!tableStillFree) {
            setSelectedTableNumber(stillValidSlot.availableTables[0]?.tableNumber || '');
          }
        } else if ((data.fullSlots || []).some((s) => s.timeSlot === selectedTimeSlot)) {
          // A full slot stays selected: the customer can join its waitlist
          setSelectedTableNumber('');
        } else if (
          isModify &&
          date === reservation.date &&
          selectedTimeSlot === reservation.timeSlot
        ) {
          // Keep existing reservation slot selected if user hasn't switched away
        } else {
          setSelectedTimeSlot('');
          setSelectedTableNumber('');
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, partySize, seatingArea]);

  const availableSlots = (availability?.availableSlots || []).filter(
    (s) => Array.isArray(s.availableTables) && s.availableTables.length > 0
  );
  // Slots with no free table (new bookings only): shown as "Full" so the customer can join the waitlist
  const fullSlots = isModify ? [] : availability?.fullSlots || [];
  const isFullSlotSelected = fullSlots.some((s) => s.timeSlot === selectedTimeSlot);
  const allSlots = [
    ...availableSlots.map((s) => ({ ...s, full: false })),
    ...fullSlots.map((s) => ({ ...s, full: true })),
  ].sort((a, b) => a.timeSlot.localeCompare(b.timeSlot));
  const activeSlot = availableSlots.find((s) => s.timeSlot === selectedTimeSlot);
  const matchingTables = activeSlot?.availableTables || [];

  const chosenTable = matchingTables.find((t) => t.tableNumber === selectedTableNumber);
  const weatherArea = chosenTable?.seatingArea || seatingArea;

  const isKeepingCurrentSlotInModify =
    isModify && date === reservation.date && selectedTimeSlot === reservation.timeSlot;

  const handleSelectSlot = (timeSlotValue) => {
    setSelectedTimeSlot(timeSlotValue);
    const chosenSlot = availableSlots.find((s) => s.timeSlot === timeSlotValue);
    setSelectedTableNumber(chosenSlot?.availableTables[0]?.tableNumber || '');
    setSubmitError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    if (!selectedTimeSlot) {
      setSubmitError('Please select an available time slot.');
      return;
    }
    if (!customerName.trim()) {
      setSubmitError('Please enter guest name.');
      return;
    }

    const payload = {
      date,
      timeSlot: selectedTimeSlot,
      partySize: Number(partySize),
      seatingArea,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      customerPhone: customerPhone.trim(),
      specialRequests: specialRequests.trim(),
    };

    if (selectedTableNumber) {
      payload.tableNumber = selectedTableNumber;
    }

    setSubmitting(true);
    try {
      saveProfile({
        name: payload.customerName,
        email: payload.customerEmail,
        phone: payload.customerPhone,
      });
      if (isFullSlotSelected) {
        setJoinedEntry(await joinWaitlist(payload));
        return;
      }
      const saved = isModify
        ? await modifyReservation(reservation._id, payload)
        : await createReservation(payload);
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
              {isModify ? `Modify Reservation · ${venueName}` : `Reserve a Table · ${venueName}`}
            </h2>
            <p className="mt-0.5 text-sm text-stone-500">
              {availability?.openingHours
                ? `Open ${availability.openingHours.openTime} – ${availability.openingHours.closeTime} (${availability.openingHours.reservationDurationMinutes}-min dining window)`
                : "Book a shared dining table in Chef's Chair food hall."}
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

        {joinedEntry ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">On the waitlist</p>
              <h3 className="mt-1 font-display text-xl">
                You are #{joinedEntry.position} in line · {joinedEntry.date} at {joinedEntry.startTime}
              </h3>
              <p className="mt-2 text-sm">
                If a table opens up you will get a notification, and the table is held for you for{' '}
                {joinedEntry.offerMinutes} minutes. Confirm it in My Reservations.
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
                {confirmedBooking.venueName || venueName} — Table {confirmedBooking.tableNumber}
              </h3>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-emerald-700">Date</dt>
                  <dd className="font-semibold">{confirmedBooking.date}</dd>
                </div>
                <div>
                  <dt className="text-emerald-700">Time</dt>
                  <dd className="font-semibold">
                    {confirmedBooking.timeSlot} – {confirmedBooking.endTime}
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
            {/* Step 1: Date, Party Size & Seating Area */}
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
                    Seating Area
                  </label>
                  <select
                    id="res-area"
                    value={seatingArea}
                    onChange={(e) => setSeatingArea(e.target.value)}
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
                    {reservation.timeSlot} – {reservation.endTime}
                  </strong>{' '}
                  (Table {reservation.tableNumber}). You can keep this time or pick a new slot below.
                </p>
              )}

              {!loadingSlots && !slotsError && allSlots.length === 0 && !isKeepingCurrentSlotInModify ? (
                <div className="rounded-lg border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
                  No tables at {venueName} match a party of {partySize} in{' '}
                  {seatingArea === 'any' ? 'any seating area' : seatingArea} on {date}. Try another
                  seating area, party size, or date (or configure tables in Owner Mode).
                </div>
              ) : (
                <>
                  <div>
                    <label
                      className="mb-1 block text-sm font-medium text-stone-700"
                      htmlFor="res-time-slot"
                    >
                      Time Slot
                    </label>
                    <select
                      id="res-time-slot"
                      value={selectedTimeSlot}
                      onChange={(e) => handleSelectSlot(e.target.value)}
                      disabled={loadingSlots || (allSlots.length === 0 && !isKeepingCurrentSlotInModify)}
                      required
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine disabled:bg-stone-100 disabled:text-stone-500"
                    >
                      <option value="">Select a time slot</option>
                      {isKeepingCurrentSlotInModify && !activeSlot && (
                        <option value={reservation.timeSlot}>
                          {formatTime12h(reservation.timeSlot)} – {formatTime12h(reservation.endTime)}{' '}
                          (Current slot · Table {reservation.tableNumber})
                        </option>
                      )}
                      {allSlots.map((slot) => (
                        <option key={slot.timeSlot} value={slot.timeSlot}>
                          {formatTime12h(slot.timeSlot)} – {formatTime12h(slot.endTime)}{' '}
                          {slot.full
                            ? '(Full · join waitlist)'
                            : `(${slot.availableTables.length} ${
                                slot.availableTables.length === 1 ? 'table' : 'tables'
                              } available)`}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isFullSlotSelected && (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      Every table is booked for this time. Join the waitlist and we will notify you if one opens up
                      (the table is then held for you for {availability?.waitlistOfferMinutes || 15} minutes).
                    </p>
                  )}

                  {activeSlot && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-stone-600">
                        Available tables for {formatTime12h(activeSlot.timeSlot)} –{' '}
                        {formatTime12h(activeSlot.endTime)}:
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {matchingTables.map((t) => {
                          const chosen = selectedTableNumber === t.tableNumber;
                          return (
                            <button
                              key={t._id || t.tableNumber}
                              type="button"
                              onClick={() => setSelectedTableNumber(t.tableNumber)}
                              className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition ${
                                chosen
                                  ? 'border-pine bg-pine-soft ring-1 ring-pine'
                                  : 'border-stone-200 bg-white hover:border-stone-400'
                              }`}
                            >
                              <span className="text-sm font-semibold text-stone-900">
                                Table {t.tableNumber}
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
              {weatherRestaurantId && (
                <WeatherBanner
                  restaurantId={weatherRestaurantId}
                  date={date}
                  time={selectedTimeSlot}
                  seatingArea={weatherArea}
                  onChooseIndoor={() => setSeatingArea('indoor')}
                />
              )}
            </section>

            {/* Step 3: Guest Details */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                3. Guest Details
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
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
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-email">
                    Email (optional)
                  </label>
                  <input
                    id="res-email"
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="you@example.com"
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
                disabled={submitting || !selectedTimeSlot}
                className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting
                  ? 'Saving…'
                  : isFullSlotSelected
                  ? 'Join Waitlist'
                  : isModify
                  ? 'Save Changes'
                  : 'Confirm Reservation'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

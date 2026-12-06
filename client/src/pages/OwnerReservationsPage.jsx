import { useCallback, useEffect, useState } from 'react';
import { RESERVATION_STATUS_STYLES, SEATING_AREAS } from '../constants';
import OwnerWaitlist from '../components/OwnerWaitlist.jsx';
import OwnerWeatherPanel from '../weather/OwnerWeatherPanel.jsx'; // Weather feature
import {
  fetchVenueConfig,
  fetchVenueReservations,
  updateReservationStatus,
  updateVenueConfig,
} from '../api/reservationApi';

const STATUS_FILTERS = [
  'All',
  'Pending',
  'Confirmed',
  'CheckedIn',
  'Completed',
  'Declined',
  'Cancelled',
  'NoShow',
];

export default function OwnerReservationsPage({ weatherRestaurantId = null }) {
  const [activeTab, setActiveTab] = useState('reservations'); // 'reservations' | 'tables'

  // Incoming reservations state
  const [reservations, setReservations] = useState([]);
  const [loadingReservations, setLoadingReservations] = useState(true);
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [resNotice, setResNotice] = useState(null);

  // Global Chef's Chair Venue Config state
  const [loadingVenue, setLoadingVenue] = useState(true);
  const [venueName, setVenueName] = useState("Chef's Chair");
  const [openTime, setOpenTime] = useState('10:00');
  const [closeTime, setCloseTime] = useState('22:00');
  const [slotDurationMinutes, setSlotDurationMinutes] = useState(30);
  const [reservationDurationMinutes, setReservationDurationMinutes] = useState(90);
  const [tables, setTables] = useState([]);
  const [newTable, setNewTable] = useState({
    tableNumber: '',
    seatingArea: 'indoor',
    capacity: 4,
    isActive: true,
  });
  const [savingVenue, setSavingVenue] = useState(false);
  const [tableNotice, setTableNotice] = useState(null);

  const loadVenue = useCallback(async () => {
    setLoadingVenue(true);
    try {
      const cfg = await fetchVenueConfig();
      setVenueName(cfg.venueName || "Chef's Chair");
      setOpenTime(cfg.openingHours?.openTime || '10:00');
      setCloseTime(cfg.openingHours?.closeTime || '22:00');
      setSlotDurationMinutes(cfg.openingHours?.slotDurationMinutes ?? 30);
      setReservationDurationMinutes(cfg.openingHours?.reservationDurationMinutes || 90);
      setTables(
        (cfg.tables || []).map((t) => ({
          _id: t._id,
          tableNumber: t.tableNumber,
          seatingArea: t.seatingArea,
          capacity: t.capacity,
          isActive: t.isActive !== false,
        }))
      );
    } catch (err) {
      setTableNotice({ type: 'error', text: err.message });
    } finally {
      setLoadingVenue(false);
    }
  }, []);

  const loadReservations = useCallback(async () => {
    setLoadingReservations(true);
    setResNotice(null);
    try {
      const data = await fetchVenueReservations({
        date: dateFilter,
        status: statusFilter,
      });
      setReservations(data);
    } catch (err) {
      setResNotice({ type: 'error', text: err.message });
    } finally {
      setLoadingReservations(false);
    }
  }, [dateFilter, statusFilter]);

  useEffect(() => {
    loadVenue();
  }, [loadVenue]);

  useEffect(() => {
    if (activeTab === 'reservations') {
      loadReservations();
    }
  }, [activeTab, loadReservations]);

  const handleStatusChange = async (id, nextStatus) => {
    setResNotice(null);
    try {
      await updateReservationStatus(id, nextStatus);
      setResNotice({ type: 'ok', text: `Reservation marked as ${nextStatus}.` });
      await loadReservations();
    } catch (err) {
      setResNotice({ type: 'error', text: err.message });
    }
  };

  const handleAddTable = (e) => {
    e.preventDefault();
    setTableNotice(null);
    const num = newTable.tableNumber.trim();
    if (!num) {
      setTableNotice({ type: 'error', text: 'Enter a table number (e.g. T1, R-4).' });
      return;
    }
    if (tables.some((t) => t.tableNumber.trim().toLowerCase() === num.toLowerCase())) {
      setTableNotice({ type: 'error', text: `Table "${num}" already exists.` });
      return;
    }
    const cap = Number(newTable.capacity);
    if (!Number.isInteger(cap) || cap < 1) {
      setTableNotice({ type: 'error', text: 'Capacity must be at least 1.' });
      return;
    }
    setTables((prev) => [
      ...prev,
      {
        tableNumber: num,
        seatingArea: newTable.seatingArea,
        capacity: cap,
        isActive: newTable.isActive,
      },
    ]);
    setNewTable({ tableNumber: '', seatingArea: 'indoor', capacity: 4, isActive: true });
  };

  const handleUpdateTableField = (index, field, value) => {
    setTables((prev) =>
      prev.map((t, idx) => (idx === index ? { ...t, [field]: value } : t))
    );
  };

  const handleRemoveTable = (index) => {
    setTables((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveVenue = async (e) => {
    e.preventDefault();
    setTableNotice(null);
    setSavingVenue(true);
    try {
      const updated = await updateVenueConfig({
        venueName: venueName.trim() || "Chef's Chair",
        openingHours: {
          openTime,
          closeTime,
          slotDurationMinutes: Number(slotDurationMinutes),
          reservationDurationMinutes: Number(reservationDurationMinutes),
        },
        tables: tables.map((t) => ({
          ...(t._id ? { _id: t._id } : {}),
          tableNumber: t.tableNumber.trim(),
          seatingArea: t.seatingArea,
          capacity: Number(t.capacity),
          isActive: Boolean(t.isActive),
        })),
      });
      setTables(
        (updated.tables || []).map((t) => ({
          _id: t._id,
          tableNumber: t.tableNumber,
          seatingArea: t.seatingArea,
          capacity: t.capacity,
          isActive: t.isActive !== false,
        }))
      );
      setTableNotice({ type: 'ok', text: "Chef's Chair tables and opening hours saved." });
    } catch (err) {
      setTableNotice({ type: 'error', text: err.message });
    } finally {
      setSavingVenue(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 text-stone-900">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-stone-900">
            {venueName} · Tables & Reservations
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Manage incoming reservations and configure the shared {venueName} seating floor plan.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-stone-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab('reservations')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
              activeTab === 'reservations'
                ? 'bg-pine text-white'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            Incoming Reservations
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tables')}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
              activeTab === 'tables'
                ? 'bg-pine text-white'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            Tables & Opening Hours ({tables.length})
          </button>
        </div>
      </div>

      {activeTab === 'reservations' ? (
        <section className="space-y-4">
          {weatherRestaurantId && (
            <OwnerWeatherPanel restaurantId={weatherRestaurantId} refreshKey={reservations} />
          )}

          <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    statusFilter === st
                      ? 'border-pine bg-pine text-white'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="owner-date-filter" className="text-xs font-medium text-stone-600">
                Date:
              </label>
              <input
                id="owner-date-filter"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {resNotice && (
            <p
              role={resNotice.type === 'error' ? 'alert' : 'status'}
              className={`rounded-md px-3 py-2 text-sm ${
                resNotice.type === 'error'
                  ? 'bg-red-50 text-red-700'
                  : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              {resNotice.text}
            </p>
          )}

          {loadingReservations ? (
            <p className="text-sm text-stone-500">Loading reservations…</p>
          ) : reservations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-stone-600">
              No reservations match the current filters.
              {!loadingVenue && tables.length === 0 && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('tables')}
                    className="rounded-md bg-pine px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark"
                  >
                    Set up Chef&apos;s Chair tables first
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {reservations.map((r) => {
                const badgeClass =
                  RESERVATION_STATUS_STYLES[r.status] ||
                  'bg-stone-100 text-stone-700 border-stone-200';
                return (
                  <article
                    key={r._id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="font-semibold text-stone-900">{r.customerName}</h3>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
                        >
                          {r.status}
                        </span>
                        {r.customerEmail && (
                          <span className="text-xs text-stone-500">{r.customerEmail}</span>
                        )}
                        {r.customerPhone && (
                          <span className="text-xs text-stone-500">{r.customerPhone}</span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-700">
                        <span>
                          <strong>Date:</strong> {r.date}
                        </span>
                        <span>
                          <strong>Time:</strong> {r.timeSlot} – {r.endTime}
                        </span>
                        <span>
                          <strong>Party:</strong> {r.partySize}
                        </span>
                        <span className="capitalize">
                          <strong>Table:</strong> {r.tableNumber} ({r.seatingArea})
                        </span>
                      </div>

                      {r.specialRequests && (
                        <p className="text-xs text-stone-600">
                          <strong>Special request:</strong> {r.specialRequests}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === 'Pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(r._id, 'Confirmed')}
                            className="rounded-md bg-pine px-3 py-1.5 text-xs font-semibold text-white hover:bg-pine-dark"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(r._id, 'Declined')}
                            className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {r.status === 'Confirmed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(r._id, 'CheckedIn')}
                            className="rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                          >
                            Check In (manual)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(r._id, 'NoShow')}
                            className="rounded-md border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-50"
                          >
                            No-Show
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStatusChange(r._id, 'Declined')}
                            className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {r.status === 'CheckedIn' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(r._id, 'Completed')}
                          className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                        >
                          Mark Completed
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {weatherRestaurantId && <OwnerWaitlist restaurantId={weatherRestaurantId} />}
        </section>
      ) : (
        <section className="space-y-6">
          {tableNotice && (
            <p
              role={tableNotice.type === 'error' ? 'alert' : 'status'}
              className={`rounded-md px-3 py-2 text-sm ${
                tableNotice.type === 'error'
                  ? 'bg-red-50 text-red-700'
                  : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              {tableNotice.text}
            </p>
          )}

          {loadingVenue ? (
            <p className="text-sm text-stone-500">Loading venue configuration…</p>
          ) : (
            <>
              <form
                onSubmit={handleSaveVenue}
                className="space-y-6 rounded-xl border border-stone-200 bg-white p-6 shadow-sm"
              >
                <div>
                  <h2 className="font-display text-xl text-stone-900">
                    Chef&apos;s Chair Opening Hours & Slot Settings
                  </h2>
                  <div className="mt-3 grid gap-4 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="open-time">
                        Opening Time
                      </label>
                      <input
                        id="open-time"
                        type="time"
                        value={openTime}
                        onChange={(e) => setOpenTime(e.target.value)}
                        required
                        className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="close-time">
                        Closing Time
                      </label>
                      <input
                        id="close-time"
                        type="time"
                        value={closeTime}
                        onChange={(e) => setCloseTime(e.target.value)}
                        required
                        className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="slot-interval">
                        Buffer Interval Between Slots (mins)
                      </label>
                      <input
                        id="slot-interval"
                        type="number"
                        min={0}
                        step={5}
                        value={slotDurationMinutes}
                        onChange={(e) => setSlotDurationMinutes(e.target.value)}
                        required
                        className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                      />
                      <p className="mt-1 text-xs text-stone-500">
                        Gap after a booking ends before the next slot starts.
                      </p>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor="res-duration">
                        Dining Duration (mins)
                      </label>
                      <input
                        id="res-duration"
                        type="number"
                        min={30}
                        step={15}
                        value={reservationDurationMinutes}
                        onChange={(e) => setReservationDurationMinutes(e.target.value)}
                        required
                        className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-5">
                  <h2 className="font-display text-xl text-stone-900">
                    Global Venue Floor Plan ({tables.length} tables)
                  </h2>
                  {tables.length === 0 ? (
                    <p className="mt-2 text-sm text-stone-500">
                      No tables configured yet. Add tables below, then click Save Configuration.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {tables.map((t, index) => (
                        <div
                          key={t._id || `new-${index}`}
                          className="grid items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:grid-cols-12"
                        >
                          <div className="sm:col-span-3">
                            <input
                              type="text"
                              value={t.tableNumber}
                              onChange={(e) =>
                                handleUpdateTableField(index, 'tableNumber', e.target.value)
                              }
                              placeholder="Table #"
                              aria-label="Table number"
                              required
                              className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <select
                              value={t.seatingArea}
                              onChange={(e) =>
                                handleUpdateTableField(index, 'seatingArea', e.target.value)
                              }
                              aria-label="Seating area"
                              className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900"
                            >
                              {SEATING_AREAS.map((area) => (
                                <option key={area.value} value={area.value}>
                                  {area.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="number"
                              min={1}
                              value={t.capacity}
                              onChange={(e) =>
                                handleUpdateTableField(index, 'capacity', Number(e.target.value))
                              }
                              aria-label="Capacity"
                              required
                              className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-stone-700">
                              <input
                                type="checkbox"
                                checked={t.isActive}
                                onChange={(e) =>
                                  handleUpdateTableField(index, 'isActive', e.target.checked)
                                }
                                className="h-4 w-4"
                              />
                              Active
                            </label>
                          </div>
                          <div className="flex justify-end sm:col-span-2">
                            <button
                              type="button"
                              onClick={() => handleRemoveTable(index)}
                              className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end border-t border-stone-200 pt-4">
                  <button
                    type="submit"
                    disabled={savingVenue}
                    className="rounded-md bg-pine px-4 py-2 text-sm font-semibold text-white hover:bg-pine-dark disabled:opacity-50"
                  >
                    {savingVenue ? 'Saving…' : 'Save Configuration'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleAddTable}
                className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <h3 className="font-display text-lg text-stone-900">
                  Add a Table to Chef&apos;s Chair
                </h3>
                <p className="mt-0.5 text-xs text-stone-500">
                  Add tables here, then click &ldquo;Save Configuration&rdquo; above to persist
                  changes.
                </p>
                <div className="mt-3 grid items-end gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="new-t-num">
                      Table Number
                    </label>
                    <input
                      id="new-t-num"
                      type="text"
                      placeholder="e.g. T1, R-4"
                      value={newTable.tableNumber}
                      onChange={(e) => setNewTable({ ...newTable, tableNumber: e.target.value })}
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="new-t-area">
                      Seating Area
                    </label>
                    <select
                      id="new-t-area"
                      value={newTable.seatingArea}
                      onChange={(e) => setNewTable({ ...newTable, seatingArea: e.target.value })}
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                    >
                      {SEATING_AREAS.map((area) => (
                        <option key={area.value} value={area.value}>
                          {area.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700" htmlFor="new-t-cap">
                      Seats (Capacity)
                    </label>
                    <input
                      id="new-t-cap"
                      type="number"
                      min={1}
                      value={newTable.capacity}
                      onChange={(e) => setNewTable({ ...newTable, capacity: e.target.value })}
                      className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-md border border-pine bg-white px-4 py-2 text-sm font-semibold text-pine hover:bg-pine-soft"
                  >
                    + Add Table
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}
    </div>
  );
}

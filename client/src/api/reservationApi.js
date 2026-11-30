// Server calls for the Table Reservation module.
// Follows the same devUser (x-user-id / x-user-role) header convention as menuApi.js.

let devCustomer = { id: 'dev-customer', role: 'customer' };
let devOwner = { id: 'dev-owner', role: 'owner' };

export const getDevCustomer = () => devCustomer;
export const setDevCustomer = (userOrId) => {
  if (typeof userOrId === 'string') {
    const trimmed = userOrId.trim();
    if (trimmed) devCustomer = { id: trimmed, role: 'customer' };
  } else if (userOrId?.id) {
    devCustomer = { id: userOrId.id, role: userOrId.role || 'customer' };
  }
};

export const getDevOwner = () => devOwner;
export const setDevOwner = (userOrId) => {
  if (typeof userOrId === 'string') {
    const trimmed = userOrId.trim();
    if (trimmed) devOwner = { id: trimmed, role: 'owner' };
  } else if (userOrId?.id) {
    devOwner = { id: userOrId.id, role: userOrId.role || 'owner' };
  }
};

async function request(path, { method = 'GET', body, as = 'customer' } = {}) {
  const actor = as === 'owner' ? devOwner : devCustomer;
  const headers = {
    'x-user-id': actor.id,
    'x-user-role': actor.role,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Request failed');
  return data;
}

// Owner: update restaurant tables, openingHours, and slotDurationMinutes
export const updateRestaurantTables = (restaurantId, payload) =>
  request(`/restaurants/${restaurantId}/tables`, { method: 'PUT', body: payload, as: 'owner' });

// Customer/Public: query available 30-min time slots and matching free tables
export const fetchAvailability = ({ restaurantId, date, partySize, seatingPreference }) => {
  const params = new URLSearchParams({
    restaurantId,
    date,
    partySize: String(partySize),
  });
  if (seatingPreference && seatingPreference !== 'any') {
    params.set('seatingPreference', seatingPreference);
  }
  return request(`/reservations/availability?${params.toString()}`, { as: 'customer' });
};

// Customer: create a reservation
export const createReservation = (payload) =>
  request('/reservations', { method: 'POST', body: payload, as: 'customer' });

// Customer: list all reservations belonging to the active customer
export const fetchMyReservations = () =>
  request('/reservations/my', { as: 'customer' });

// Customer: modify date, time, party size, seating preference, or table
export const modifyReservation = (id, payload) =>
  request(`/reservations/${id}`, { method: 'PATCH', body: payload, as: 'customer' });

// Customer: cancel a Pending or Confirmed reservation
export const cancelReservation = (id) =>
  request(`/reservations/${id}/cancel`, { method: 'PATCH', as: 'customer' });

// Owner: list incoming reservations for a restaurant with optional date/status filters
export const fetchRestaurantReservations = (restaurantId, filters = {}) => {
  const params = new URLSearchParams();
  if (filters.date) params.set('date', filters.date);
  if (filters.status && filters.status !== 'All') params.set('status', filters.status);
  const qs = params.toString();
  return request(`/reservations/restaurant/${restaurantId}${qs ? `?${qs}` : ''}`, { as: 'owner' });
};

// Owner: transition reservation status (Confirmed, Declined, Checked-In, Completed)
export const updateReservationStatus = (id, status) =>
  request(`/reservations/${id}/status`, { method: 'PATCH', body: { status }, as: 'owner' });

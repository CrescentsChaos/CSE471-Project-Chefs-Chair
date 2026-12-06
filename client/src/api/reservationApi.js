// Server calls for Chef's Chair global Table Reservation & Venue module.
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

// Global Chef's Chair Venue Config
export const fetchVenueConfig = () =>
  request('/reservations/venue', { as: 'customer' });

export const updateVenueConfig = (payload) =>
  request('/reservations/venue', { method: 'PUT', body: payload, as: 'owner' });

// Customer/Public: query available time slots and matching free tables globally for Chef's Chair
export const fetchAvailability = ({ date, partySize, seatingArea }) => {
  const params = new URLSearchParams({
    date,
    partySize: String(partySize),
  });
  if (seatingArea && seatingArea !== 'any') {
    params.set('seatingArea', seatingArea);
  }
  return request(`/reservations/availability?${params.toString()}`, { as: 'customer' });
};

// Customer: create a reservation directly at Chef's Chair
export const createReservation = (payload) =>
  request('/reservations', { method: 'POST', body: payload, as: 'customer' });

// Customer: list reservations for the active customer (supports optional date, status, customerEmail, customerPhone)
export const fetchMyReservations = (filters = {}) => {
  const params = new URLSearchParams();
  if (filters.date) params.set('date', filters.date);
  if (filters.status && filters.status !== 'All') params.set('status', filters.status);
  if (filters.customerEmail) params.set('customerEmail', filters.customerEmail);
  if (filters.customerPhone) params.set('customerPhone', filters.customerPhone);
  const qs = params.toString();
  return request(`/reservations${qs ? `?${qs}` : ''}`, { as: 'customer' });
};

// Customer: modify date, timeSlot, partySize, seatingArea, tableNumber, or notes
export const modifyReservation = (id, payload) =>
  request(`/reservations/${id}`, { method: 'PATCH', body: payload, as: 'customer' });

// Customer: cancel a Pending or Confirmed reservation
export const cancelReservation = (id) =>
  request(`/reservations/${id}`, { method: 'PATCH', body: { status: 'Cancelled' }, as: 'customer' });

// Owner: list all reservations for Chef's Chair with optional filters
export const fetchVenueReservations = (filters = {}) => {
  const params = new URLSearchParams();
  if (filters.date) params.set('date', filters.date);
  if (filters.status && filters.status !== 'All') params.set('status', filters.status);
  if (filters.customerEmail) params.set('customerEmail', filters.customerEmail);
  if (filters.customerPhone) params.set('customerPhone', filters.customerPhone);
  const qs = params.toString();
  return request(`/reservations${qs ? `?${qs}` : ''}`, { as: 'owner' });
};

// Owner: transition reservation status (Confirmed, Declined, CheckedIn, Completed, NoShow)
export const updateReservationStatus = (id, status) =>
  request(`/reservations/${id}/status`, { method: 'PATCH', body: { status }, as: 'owner' });

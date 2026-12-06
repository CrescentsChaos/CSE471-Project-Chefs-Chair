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

async function request(path, { method = 'GET', body, form, as = 'customer' } = {}) {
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
    body: form || (body !== undefined ? JSON.stringify(body) : undefined), // FormData sets its own content type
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

// ---------------------------------------------------------------------------
// Waitlist, notifications, orders, QR verification
// ---------------------------------------------------------------------------
export { request };

// Remember the customer's contact details on this device so forms are pre-filled
const PROFILE_KEY = 'ct_customer_profile';
export const loadProfile = () => {
  try {
    return { name: '', email: '', phone: '', ...JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}') };
  } catch {
    return { name: '', email: '', phone: '' };
  }
};
export const saveProfile = (profile) => {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    /* storage unavailable: nothing to do */
  }
};

// Waitlist (customer)
export const joinWaitlist = (payload) => request('/waitlist', { method: 'POST', body: payload });
export const fetchMyWaitlist = () => request('/waitlist/my');
export const confirmWaitlistOffer = (id) => request(`/waitlist/${id}/confirm`, { method: 'POST' });
export const leaveWaitlist = (id) => request(`/waitlist/${id}/leave`, { method: 'PATCH' });
// Waitlist (owner)
export const fetchRestaurantWaitlist = (restaurantId) =>
  request(`/waitlist/restaurant/${restaurantId}`, { as: 'owner' });

// Notifications (customer)
export const fetchNotifications = () => request('/notifications');
export const markNotificationRead = (id) => request(`/notifications/${id}/read`, { method: 'PATCH' });
export const markAllNotificationsRead = () => request('/notifications/read-all', { method: 'PATCH' });

// Orders (customer)
export const createOrder = (payload) => request('/orders', { method: 'POST', body: payload });
export const fetchMyOrders = () => request('/orders/my');
export const cancelOrder = (id) => request(`/orders/${id}/cancel`, { method: 'PATCH' });
// Orders (owner)
export const fetchRestaurantOrders = (restaurantId, status) =>
  request(`/orders/restaurant/${restaurantId}${status && status !== 'All' ? `?status=${status}` : ''}`, { as: 'owner' });
export const updateOrderStatus = (id, status) =>
  request(`/orders/${id}/status`, { method: 'PATCH', body: { status }, as: 'owner' });

// Staff: verify a scanned QR code (checks in a reservation / confirms an order handover)
export const verifyQr = (code) => request('/qr/verify', { method: 'POST', body: { code }, as: 'owner' });

// Site pictures: slot is 'logo' or 'hero' (the background). Empty string = default picture.
export const fetchBranding = () => request('/branding');
export const uploadBrandingPicture = (slot, file) => {
  const form = new FormData();
  form.append('image', file);
  return request(`/branding/${slot}`, { method: 'PUT', form, as: 'owner' });
};
export const resetBrandingPicture = (slot) => request(`/branding/${slot}`, { method: 'DELETE', as: 'owner' });

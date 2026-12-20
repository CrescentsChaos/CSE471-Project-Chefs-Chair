// Server calls for Chef's Chair Auth, Table Reservation, Waitlist, Orders, Addresses, and QR modules.
import { loadAuthSession } from '../utils/authStorage';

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
  const session = loadAuthSession();
  const headers = {};
  if (session.token && session.user) {
    headers.Authorization = `Bearer ${session.token}`;
    headers['x-user-id'] = String(session.user.id || session.user._id);
    headers['x-user-role'] = session.user.role;
  } else {
    const actor = as === 'owner' ? devOwner : devCustomer;
    headers['x-user-id'] = actor.id;
    headers['x-user-role'] = actor.role;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: form || (body !== undefined ? JSON.stringify(body) : undefined), // FormData sets its own content type
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status})`);
  return data;
}

// Auth
export const authRegister = (payload) => request('/auth/register', { method: 'POST', body: payload });
export const authLogin = (payload) => request('/auth/login', { method: 'POST', body: payload });
export const authMe = () => request('/auth/me');
export const authSetupRestaurant = (payload) => request('/auth/setup-restaurant', { method: 'POST', body: payload });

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
export const fetchVenueWaitlist = () => request('/waitlist/venue', { as: 'owner' });

// Notifications (customer)
export const fetchNotifications = () => request('/notifications');
export const markNotificationRead = (id) => request(`/notifications/${id}/read`, { method: 'PATCH' });
export const markAllNotificationsRead = () => request('/notifications/read-all', { method: 'PATCH' });

// Orders (customer)
export const fetchDeliverySlots = (restaurantId, date) =>
  request(`/orders/delivery-slots?restaurantId=${encodeURIComponent(restaurantId)}&date=${encodeURIComponent(date)}`);
export const createOrder = (payload) => request('/orders', { method: 'POST', body: payload });
export const createRecurringOrder = (payload) => request('/orders/recurring', { method: 'POST', body: payload });
export const fetchMyOrders = () => request('/orders/my');

// Downloads the PDF receipt of a completed/delivered order (can be repeated any time)
export async function downloadReceipt(orderId) {
  const session = loadAuthSession();
  const headers =
    session.token && session.user
      ? {
          Authorization: `Bearer ${session.token}`,
          'x-user-id': String(session.user.id || session.user._id),
          'x-user-role': session.user.role,
        }
      : { 'x-user-id': devCustomer.id, 'x-user-role': devCustomer.role };

  const res = await fetch(`/api/orders/${orderId}/receipt`, { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || 'Could not download the receipt');
  }
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'receipt.pdf';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
export const fetchMyRecurringPlans = () => request('/orders/recurring/my');
export const updateOrder = (id, payload) => request(`/orders/${id}`, { method: 'PATCH', body: payload });
export const rescheduleOrder = (id, payload) => request(`/orders/${id}/reschedule`, { method: 'PATCH', body: payload });
export const cancelOrder = (id) => request(`/orders/${id}/cancel`, { method: 'PATCH' });
export const cancelRecurringPlan = (planId) => request(`/orders/recurring/${planId}/cancel`, { method: 'PATCH' });
// Orders (owner)
export const fetchRestaurantOrders = (restaurantId, status) =>
  request(`/orders/restaurant/${restaurantId}${status && status !== 'All' ? `?status=${status}` : ''}`, { as: 'owner' });
export const fetchRestaurantScheduleQueue = (restaurantId, date) =>
  request(`/orders/restaurant/${restaurantId}/schedule-queue${date ? `?date=${encodeURIComponent(date)}` : ''}`, { as: 'owner' });
export const updateRestaurantDeliverySettings = (restaurantId, payload) =>
  request(`/orders/restaurant/${restaurantId}/delivery-settings`, { method: 'PUT', body: payload, as: 'owner' });
export const updateOrderStatus = (id, status) =>
  request(`/orders/${id}/status`, { method: 'PATCH', body: { status }, as: 'owner' });
export const updateRecurringPlanStatus = (planId, status) =>
  request(`/orders/recurring/${planId}/status`, { method: 'PATCH', body: { status }, as: 'owner' });

// Google Calendar OAuth (customer)
export const fetchCalendarStatus = () => request('/calendar/status');
export const fetchCalendarAuthUrl = (email = '') =>
  request(`/calendar/auth-url${email ? `?email=${encodeURIComponent(email)}` : ''}`);

// Hype Board (trending, specials, suggestions, reviews, favorites)
export const fetchHypeBoard = () => request('/hype');
export const submitDishReview = (payload) => request('/hype/reviews', { method: 'POST', body: payload });
export const toggleFavorite = (payload) => request('/hype/favorites/toggle', { method: 'POST', body: payload });

// Staff: verify a scanned QR code (checks in a reservation / confirms an order handover)
export const verifyQr = (code) => request('/qr/verify', { method: 'POST', body: { code }, as: 'owner' });

// Delivery addresses (customer) + free geocoding (OpenStreetMap Nominatim, through the server)
export const geoSearch = (q) => request(`/geo/search?q=${encodeURIComponent(q)}`);
export const geoReverse = (lat, lng) => request(`/geo/reverse?lat=${lat}&lng=${lng}`);
export const fetchMyAddresses = () => request('/addresses');
export const createAddress = (payload) => request('/addresses', { method: 'POST', body: payload });
export const updateAddress = (id, payload) => request(`/addresses/${id}`, { method: 'PUT', body: payload });
export const deleteAddress = (id) => request(`/addresses/${id}`, { method: 'DELETE' });
export const setDefaultAddress = (id) => request(`/addresses/${id}/default`, { method: 'PATCH' });
// distance, delivery-radius check and delivery fee of every saved address for one restaurant
export const fetchDeliveryQuotes = (restaurantId) =>
  request(`/addresses/quote?restaurantId=${encodeURIComponent(restaurantId)}`);

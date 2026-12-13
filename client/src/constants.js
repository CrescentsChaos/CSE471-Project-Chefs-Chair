// Keep DIETARY_TAGS in sync with server/models/Dish.js
export const DIETARY_TAGS = ['vegetarian', 'vegan', 'halal', 'gluten-free', 'dairy-free', 'nut-free', 'spicy'];

export const SPECIAL_OPTIONS = [
  { value: 'none', label: 'Not a special' },
  { value: 'daily', label: "Today's special" },
  { value: 'seasonal', label: 'Seasonal special' },
];

export const CURRENCY = '৳';

// Keep SEATING_AREAS in sync with server/models/Restaurant.js
export const SEATING_AREAS = [
  { value: 'indoor', label: 'Indoor' },
  { value: 'outdoor', label: 'Outdoor' },
  { value: 'rooftop', label: 'Rooftop' },
  { value: 'window', label: 'Window' },
];

export const RESERVATION_STATUSES = [
  'Pending',
  'Confirmed',
  'CheckedIn',
  'Completed',
  'Declined',
  'Cancelled',
  'NoShow',
];

export const RESERVATION_STATUS_STYLES = {
  Pending: 'bg-amber-100 text-amber-800 border-amber-200',
  Confirmed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  CheckedIn: 'bg-sky-100 text-sky-800 border-sky-200',
  Completed: 'bg-stone-200 text-stone-700 border-stone-300',
  Declined: 'bg-red-100 text-red-800 border-red-200',
  Cancelled: 'bg-stone-100 text-stone-500 border-stone-200',
  NoShow: 'bg-orange-100 text-orange-800 border-orange-200',
};


// Brand pictures live in client/public. Replace the files (or change the paths) to use your own.
export const BRAND = { logo: '/logo.png', logoMark: '/logo-mark.png', hero: '/hero.png', name: "Chef's Chair" };

export const ORDER_STATUS_STYLES = {
  Pending: 'bg-amber-100 text-amber-800 border-amber-200',
  Confirmed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Preparing: 'bg-sky-100 text-sky-800 border-sky-200',
  Ready: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  'Out for Delivery': 'bg-purple-100 text-purple-800 border-purple-200',
  Delivered: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  Completed: 'bg-stone-200 text-stone-700 border-stone-300',
  Declined: 'bg-red-100 text-red-800 border-red-200',
  Cancelled: 'bg-stone-100 text-stone-500 border-stone-200',
};

export const FULFILLMENT_LABELS = {
  'dine-in': 'Dine-in Pre-order',
  takeaway: 'Takeaway',
  pickup: 'Takeaway',
  delivery: 'Delivery',
};

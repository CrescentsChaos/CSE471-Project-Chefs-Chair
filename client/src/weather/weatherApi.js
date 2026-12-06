// WEATHER FEATURE - server calls (uses the same `request` helper as the rest of the app)
import { request } from '../api/reservationApi';

// Forecast for one date + time (booking page)
export const fetchForecast = ({ restaurantId, date, time }) =>
  request(`/weather/forecast?${new URLSearchParams({ restaurantId, date, time })}`);

// Next 5 days, grouped by date (weather page)
export const fetchOutlook = (restaurantId) => request(`/weather/outlook?restaurantId=${restaurantId}`);

// Owner: upcoming outdoor / rooftop reservations with their forecast
export const fetchOwnerWeather = (restaurantId) => request(`/weather/owner/${restaurantId}`, { as: 'owner' });

// Owner: latest weather lookups saved in MongoDB (+ counts)
export const fetchWeatherLogs = (restaurantId) => request(`/weather/logs/${restaurantId}`, { as: 'owner' });

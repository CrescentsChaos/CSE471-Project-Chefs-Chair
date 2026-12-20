import { getAuthHeaders } from "./utils/authStorage";

const BASE = "/api/restaurants";

async function request(url, options) {
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...getAuthHeaders(), ...(options?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status})`);
  return data;
}

export const getRestaurants = () => request(BASE);
export const createRestaurant = (body) => request(BASE, { method: "POST", body: JSON.stringify(body) });
export const updateRestaurant = (id, body) => request(`${BASE}/${id}`, { method: "PUT", body: JSON.stringify(body) });
export const deleteRestaurant = (id) => request(`${BASE}/${id}`, { method: "DELETE" });

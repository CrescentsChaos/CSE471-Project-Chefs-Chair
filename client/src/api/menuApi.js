// ALL server calls for the menu module live here.
// Components never call fetch directly, so if a URL changes you only edit this file.

// Dev-only "logged in user". When real login exists, replace the headers below
// with:  Authorization: `Bearer ${token}`
import { getAuthHeaders } from '../utils/authStorage';

let devUser = { id: "dev-owner", role: "owner" };
export const setDevUser = (user) => { devUser = user; };

async function request(path, { method = 'GET', body, isForm = false } = {}) {
  const authHeaders = getAuthHeaders();
  const headers = { ...authHeaders };
  if (!headers.Authorization && devUser) {
    headers['x-user-id'] = devUser.id;
    headers['x-user-role'] = devUser.role;
  }
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Request failed');
  return data;
}

export const menuApi = {
  // customer
  getPublicMenu: (restaurantId) => request(`/restaurants/${restaurantId}/menu`),
  // owner
  getOwnerMenu: (restaurantId) => request(`/restaurants/${restaurantId}/menu/manage`),
  createCategory: (restaurantId, data) => request(`/restaurants/${restaurantId}/categories`, { method: 'POST', body: data }),
  updateCategory: (id, data) => request(`/categories/${id}`, { method: 'PUT', body: data }),
  deleteCategory: (id) => request(`/categories/${id}`, { method: 'DELETE' }),
  createDish: (restaurantId, formData) => request(`/restaurants/${restaurantId}/dishes`, { method: 'POST', body: formData, isForm: true }),
  updateDish: (id, formData) => request(`/dishes/${id}`, { method: 'PUT', body: formData, isForm: true }),
  deleteDish: (id) => request(`/dishes/${id}`, { method: 'DELETE' }),
  setAvailability: (id, isAvailable) => request(`/dishes/${id}/availability`, { method: 'PATCH', body: { isAvailable } }),
  setSpecial: (id, specialType) => request(`/dishes/${id}/special`, { method: 'PATCH', body: { specialType } }),
};

// DEV ONLY
export const getDevRestaurants = () => request('/dev/restaurants');

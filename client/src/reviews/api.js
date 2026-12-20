import { getDevCustomer, getDevOwner } from "../api/reservationApi";
import { loadAuthSession } from "../utils/authStorage";

export async function call(path, method = "GET", body, as = "customer") {
  const session = loadAuthSession();
  const headers = { "Content-Type": "application/json" };
  if (session.token && session.user) {
    headers.Authorization = `Bearer ${session.token}`;
    headers["x-user-id"] = String(session.user.id || session.user._id);
    headers["x-user-role"] = session.user.role;
  } else {
    const user =
      as === "owner"
        ? getDevOwner()
        : as === "admin"
        ? { id: "dev-admin", role: "admin" }
        : getDevCustomer();
    headers["x-user-id"] = user.id;
    headers["x-user-role"] = user.role;
  }

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (HTTP ${res.status})`);
  return data;
}

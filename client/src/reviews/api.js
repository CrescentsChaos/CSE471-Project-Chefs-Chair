import { getDevCustomer, getDevOwner } from "../api/reservationApi";
// as = "customer" | "owner" | "admin" (temporary dev login, same as the rest of the app)
export async function call(path, method = "GET", body, as = "customer") {
  const user = as === "owner" ? getDevOwner() : as === "admin" ? { id: "dev-admin", role: "admin" } : getDevCustomer();
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", "x-user-id": user.id, "x-user-role": user.role },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

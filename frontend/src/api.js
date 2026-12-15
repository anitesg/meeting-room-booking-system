const BASE = "http://localhost:8000/api";
async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    let message = "Something went wrong.";
    try { const data = await response.json(); message = data.detail || message; } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}
export const api = {
  rooms: (capacity = "") => request(`/rooms${capacity ? `?min_capacity=${capacity}` : ""}`),
  bookings: (date = "", room = "") => {
    const p = new URLSearchParams();
    if (date) p.set("date", date);
    if (room) p.set("room_id", room);
    return request(`/bookings?${p.toString()}`);
  },
  create: (data) => request("/bookings", { method: "POST", body: JSON.stringify(data) }),
  update: (id, data) => request(`/bookings/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  cancel: (id) => request(`/bookings/${id}`, { method: "DELETE" }),
  dashboard: () => request("/dashboard"),
};

const call = async (url, opts) => {
  const tok = localStorage.getItem('token');
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, ...opts });
  if (r.status === 401 && tok) { localStorage.removeItem('token'); localStorage.removeItem('user'); location.reload(); }
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const x = d.detail;
    const msg = typeof x === 'string' ? x
      : Array.isArray(x) ? x.map(i => `${i.loc.at(-1)}: ${i.msg.replace('Value error, ', '')}`).join('; ')
      : x?.message || 'Request failed';
    throw Object.assign(new Error(msg), { alternatives: x?.alternatives || [], status: r.status });
  }
  return d;
};
const qs = o => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
export const api = {
  rooms: (min, amenity, search) => call(`/api/rooms?${qs({ min_capacity: min, amenity, search })}`),
  nextSlot: (id, m) => call(`/api/rooms/${id}/next-slot?minutes=${m}`),
  sendCode: email => call('/api/email/send-code', { method: 'POST', body: JSON.stringify({ email }) }),
  verify: (email, code) => call('/api/email/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  saveRoom: (r, id) => call(id ? `/api/rooms/${id}` : '/api/rooms', { method: id ? 'PUT' : 'POST', body: JSON.stringify(r) }),
  deleteRoom: id => call(`/api/rooms/${id}`, { method: 'DELETE' }),
  checkIn: id => call(`/api/bookings/${id}/check-in`, { method: 'POST' }),
  login: (email, password) => call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: f => call('/api/auth/register', { method: 'POST', body: JSON.stringify(f) }),
  password: (current, next) => call('/api/auth/password', { method: 'POST', body: JSON.stringify({ current, new: next }) }),
  users: () => call('/api/users'),
  setRole: (id, role) => call(`/api/users/${id}/role`, { method: 'PUT', body: JSON.stringify({ role }) }),
  activity: () => call('/api/activity'),
  ics: async id => {
    const r = await fetch(`/api/bookings/${id}/calendar.ics`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    if (!r.ok) throw new Error('Could not download the calendar file');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob()); a.download = `booking-${id}.ics`; a.click();
  },
  favorite: id => call(`/api/rooms/${id}/favorite`, { method: 'POST' }),
  waitlist: () => call('/api/waitlist'),
  joinWaitlist: w => call('/api/waitlist', { method: 'POST', body: JSON.stringify(w) }),
  leaveWaitlist: id => call(`/api/waitlist/${id}`, { method: 'DELETE' }),
  notifications: () => call('/api/notifications'),
  readAll: () => call('/api/notifications/read-all', { method: 'POST' }),
  people: () => call('/api/people'),
  decide: (id, approve) => call(`/api/bookings/${id}/decision`, { method: 'POST', body: JSON.stringify({ approve }) }),
  recommend: p => call(`/api/rooms/recommend?${qs(p)}`),
  config: () => call('/api/config'),
  analytics: () => call('/api/analytics'),
  bookings: f => call(`/api/bookings?${qs(f)}`),
  stats: () => call('/api/dashboard'),
  save: (b, id) => call(id ? `/api/bookings/${id}` : '/api/bookings', { method: id ? 'PUT' : 'POST', body: JSON.stringify(b) }),
  remove: id => call(`/api/bookings/${id}`, { method: 'DELETE' }),
};

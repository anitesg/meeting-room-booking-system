const call = async (url, opts) => {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const x = d.detail;
    const msg = typeof x === 'string' ? x
      : Array.isArray(x) ? x.map(i => `${i.loc.at(-1)}: ${i.msg.replace('Value error, ', '')}`).join('; ')
      : x?.message || 'Request failed';
    throw Object.assign(new Error(msg), { alternatives: x?.alternatives || [] });
  }
  return d;
};
const qs = o => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
export const api = {
  rooms: (min, amenity) => call(`/api/rooms?${qs({ min_capacity: min, amenity })}`),
  nextSlot: (id, m) => call(`/api/rooms/${id}/next-slot?minutes=${m}`),
  sendCode: email => call('/api/email/send-code', { method: 'POST', body: JSON.stringify({ email }) }),
  verify: (email, code) => call('/api/email/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  analytics: () => call('/api/analytics'),
  bookings: f => call(`/api/bookings?${qs(f)}`),
  stats: () => call('/api/dashboard'),
  save: (b, id) => call(id ? `/api/bookings/${id}` : '/api/bookings', { method: id ? 'PUT' : 'POST', body: JSON.stringify(b) }),
  remove: id => call(`/api/bookings/${id}`, { method: 'DELETE' }),
};

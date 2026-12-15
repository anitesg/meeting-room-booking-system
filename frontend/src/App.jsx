import React, { useEffect, useState } from "react";
import { api } from "./api";

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};
const emptyForm = () => ({ employee_name: "", meeting_title: "", room_id: "", date: localDate(), start_time: "", end_time: "", attendees: 1 });

export default function App() {
  const [rooms, setRooms] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [stats, setStats] = useState(null);
  const [capacity, setCapacity] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [filterRoom, setFilterRoom] = useState("");
  const [form, setForm] = useState(emptyForm());
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setError("");
    try {
      const [r, b, s] = await Promise.all([api.rooms(capacity), api.bookings(filterDate, filterRoom), api.dashboard()]);
      setRooms(r); setBookings(b); setStats(s);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [capacity, filterDate, filterRoom]);

  function change(e) { setForm({ ...form, [e.target.name]: e.target.value }); }

  async function submit(e) {
    e.preventDefault(); setError(""); setNotice("");
    const payload = {
      employee_name: form.employee_name.trim(),
      meeting_title: form.meeting_title.trim(),
      room_id: Number(form.room_id),
      start_at: `${form.date}T${form.start_time}:00`,
      end_at: `${form.date}T${form.end_time}:00`,
      attendees: Number(form.attendees),
    };
    try {
      if (editing) await api.update(editing, payload); else await api.create(payload);
      setNotice(editing ? "Booking updated successfully." : "Booking created successfully.");
      setForm(emptyForm()); setEditing(null); await load();
    } catch (e) { setError(e.message); }
  }

  function edit(b) {
    const start = new Date(b.start_at), end = new Date(b.end_at);
    const fmtDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    const fmtTime = d => `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
    setForm({ employee_name: b.employee_name, meeting_title: b.meeting_title, room_id: String(b.room_id), date: fmtDate(start), start_time: fmtTime(start), end_time: fmtTime(end), attendees: b.attendees });
    setEditing(b.id); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function cancel(id) {
    if (!window.confirm("Cancel this booking?")) return;
    try { await api.cancel(id); setNotice("Booking cancelled."); await load(); }
    catch (e) { setError(e.message); }
  }
  function resetForm() { setForm(emptyForm()); setEditing(null); setError(""); }

  return <main className="container">
    <header><div><p className="eyebrow">WORKPLACE TOOLS</p><h1>Meeting Room Booking</h1><p className="muted">Find a room, schedule a meeting, and manage reservations.</p></div><span className="live">● Live dashboard</span></header>
    {error && <div className="alert error">{error}</div>}
    {notice && <div className="alert success">{notice}</div>}

    {stats && <section className="stats">
      <Stat label="Total rooms" value={stats.total_rooms} />
      <Stat label="Bookings today" value={stats.bookings_today} />
      <Stat label="Occupied now" value={stats.occupied_rooms} />
      <Stat label="Available now" value={stats.available_rooms} />
    </section>}

    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">RESERVATION</p><h2>{editing ? "Edit booking" : "Book a meeting room"}</h2></div></div>
      <form onSubmit={submit} className="form-grid">
        <label>Employee name<input name="employee_name" value={form.employee_name} onChange={change} minLength="2" maxLength="120" required placeholder="Your name" /></label>
        <label>Meeting title<input name="meeting_title" value={form.meeting_title} onChange={change} minLength="2" maxLength="180" required placeholder="e.g. Sprint planning" /></label>
        <label>Meeting room<select name="room_id" value={form.room_id} onChange={change} required><option value="">Select a room</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name} · {r.capacity} seats · {r.location}</option>)}</select></label>
        <label>Booking date<input type="date" name="date" value={form.date} onChange={change} min={localDate()} required /></label>
        <label>Start time<input type="time" name="start_time" value={form.start_time} onChange={change} required /></label>
        <label>End time<input type="time" name="end_time" value={form.end_time} onChange={change} required /></label>
        <label>Number of attendees<input type="number" name="attendees" value={form.attendees} onChange={change} min="1" required /></label>
        <div className="form-actions"><button className="primary" type="submit">{editing ? "Save changes" : "Create booking"}</button>{editing && <button type="button" className="secondary" onClick={resetForm}>Cancel edit</button>}</div>
      </form>
    </section>

    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">SPACES</p><h2>Meeting rooms</h2></div>
        <label className="compact">Minimum capacity<select value={capacity} onChange={e => setCapacity(e.target.value)}><option value="">Any capacity</option><option value="4">4+ seats</option><option value="6">6+ seats</option><option value="8">8+ seats</option><option value="10">10+ seats</option><option value="16">16 seats</option></select></label>
      </div>
      <div className="room-grid">{rooms.map(r => <article className="room-card" key={r.id}><div className="room-icon">▦</div><h3>{r.name}</h3><p>{r.location}</p><strong>{r.capacity} seats</strong></article>)}</div>
      {rooms.length === 0 && <p className="muted">No rooms match this capacity.</p>}
    </section>

    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">SCHEDULE</p><h2>Bookings</h2></div></div>
      <div className="filters">
        <label>Filter by date<input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} /></label>
        <label>Filter by room<select value={filterRoom} onChange={e => setFilterRoom(e.target.value)}><option value="">All rooms</option>{rooms.map(r => <option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
        <button className="secondary clear" onClick={() => { setFilterDate(""); setFilterRoom(""); }}>Clear filters</button>
      </div>
      {loading ? <p className="muted">Loading bookings…</p> : bookings.length === 0 ? <div className="empty">No bookings found for these filters.</div> :
        <div className="table-wrap"><table><thead><tr><th>Meeting</th><th>Room</th><th>Date & time</th><th>Employee</th><th>Attendees</th><th>Actions</th></tr></thead><tbody>
          {bookings.map(b => <tr key={b.id}><td><strong>{b.meeting_title}</strong></td><td>{b.room.name}</td><td>{new Date(b.start_at).toLocaleDateString()}<small>{new Date(b.start_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})} – {new Date(b.end_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small></td><td>{b.employee_name}</td><td>{b.attendees}</td><td className="actions"><button className="text-btn" onClick={() => edit(b)}>Edit</button><button className="text-btn danger" onClick={() => cancel(b.id)}>Cancel</button></td></tr>)}
        </tbody></table></div>}
    </section>
    <footer>Meeting Room Booking System · React + FastAPI + PostgreSQL</footer>
  </main>;
}
function Stat({label, value}) { return <article className="stat"><span>{label}</span><strong>{value}</strong></article>; }

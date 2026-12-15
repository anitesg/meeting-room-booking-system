import React, { useEffect, useState } from 'react';

const API = 'http://localhost:8000/api';
const empty = {
  employee_name: '',
  email: '',
  meeting_title: '',
  room_id: '',
  start_at: '',
  end_at: '',
  attendees: 1
};
const localInput = (value) => {
  const d = new Date(value);
  const pad = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function App() {
  const [rooms,setRooms] = useState([]);
  const [bookings,setBookings] = useState([]);
  const [dashboard,setDashboard] = useState({});
  const [capacity,setCapacity] = useState('');
  const [filterDate,setFilterDate] = useState('');
  const [filterRoom,setFilterRoom] = useState('');
  const [form,setForm] = useState(empty);
  const [editing,setEditing] = useState(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);

  async function request(path, options={}) {
    const response = await fetch(API+path, {headers:{'Content-Type':'application/json'}, ...options});
    if (!response.ok) {
      let body={}; try { body=await response.json(); } catch {}
      throw new Error(body.detail || `Request failed (${response.status})`);
    }
    if (response.status === 204) return null;
    return response.json();
  }
  async function load() {
    setLoading(true); setError('');
    try {
      const [r,b,d] = await Promise.all([
        request('/rooms'+(capacity ? `?min_capacity=${capacity}` : '')),
        request('/bookings?upcoming=true'),
        request('/dashboard')
      ]);
      setRooms(r); setBookings(b); setDashboard(d);
    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { request('/seed').then(load).catch(e=>{setError(e.message);setLoading(false)}); }, []);
  useEffect(() => { if (!loading) load(); }, [capacity]);

  async function submit(e) {
    e.preventDefault(); setError('');
    try {
      const payload={...form, room_id:Number(form.room_id), attendees:Number(form.attendees),
        start_at:form.start_at+':00', end_at:form.end_at+':00'};
      await request(editing ? `/bookings/${editing}` : '/bookings', {
        method: editing ? 'PUT':'POST', body:JSON.stringify(payload)
      });
      setForm(empty); setEditing(null); await load();
    } catch(e) { setError(e.message); }
  }
     function edit(b) {
    setEditing(b.id);
    setForm({
      employee_name: b.employee_name,
      email: b.email || '',
      meeting_title: b.meeting_title,
      room_id: String(b.room_id),
      start_at: localInput(b.start_at),
      end_at: localInput(b.end_at),
      attendees: b.attendees
    });
    window.scrollTo({top:0, behavior:'smooth'});
  }
  
  async function cancel(id) {
    if (!window.confirm('Cancel this booking?')) return;
    try {
      await request(`/bookings/${id}`, {method:'DELETE'});
      await load();
    } catch(e) {
      setError(e.message);
    }
  }

  const visibleBookings=bookings.filter(b =>
    (!filterDate || b.start_at.slice(0,10)===filterDate) &&
    (!filterRoom || String(b.room_id)===filterRoom));

  return <main>
    <header><div><h1>Meeting Room Booking</h1><p>View rooms and manage meeting reservations</p></div></header>
    {error && <div className="error">{error}</div>}
    <section className="stats">
      <Stat label="Total meeting rooms" value={dashboard.total_rooms}/>
      <Stat label="Bookings today" value={dashboard.bookings_today}/>
      <Stat label="Currently occupied" value={dashboard.occupied_rooms}/>
      <Stat label="Currently available" value={dashboard.available_rooms}/>
    </section>

    <section className="panel">
      <h2>{editing ? 'Edit booking' : 'Book a meeting room'}</h2>
      <form onSubmit={submit} className="form-grid">
        <label>Employee name<label>
  Email address
  <input
    required
    type="email"
    placeholder="Enter your email address"
    value={form.email}
    onChange={e => setForm({...form, email: e.target.value})}
  />
</label>
  Email address
  <input
    required
    type="email"
    placeholder="Enter your email address"
    value={form.email}
    onChange={e => setForm({...form, email: e.target.value})}
  />
</label>
        <label>Meeting title<input required maxLength="200" value={form.meeting_title} onChange={e=>setForm({...form,meeting_title:e.target.value})}/></label>
        <label>Meeting room<select required value={form.room_id} onChange={e=>setForm({...form,room_id:e.target.value})}><option value="">Select room</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.name} (capacity {r.capacity})</option>)}</select></label>
        <label>Booking date & start time<input required type="datetime-local" value={form.start_at} onChange={e=>setForm({...form,start_at:e.target.value})}/></label>
        <label>End time<input required type="datetime-local" value={form.end_at} onChange={e=>setForm({...form,end_at:e.target.value})}/></label>
        <label>Number of attendees<input required type="number" min="1" value={form.attendees} onChange={e=>setForm({...form,attendees:e.target.value})}/></label>
        <div className="actions"><button>{editing?'Save changes':'Book room'}</button>{editing && <button type="button" className="secondary" onClick={()=>{setEditing(null);setForm(empty)}}>Cancel edit</button>}</div>
      </form>
    </section>

    <section className="panel">
      <div className="section-head"><h2>Meeting rooms</h2><label className="inline">Minimum seating capacity
        <input type="number" min="1" placeholder="Any" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label></div>
      {loading ? <p>Loading rooms...</p> : rooms.length===0 ? <p>No rooms match this capacity.</p> :
        <div className="room-grid">{rooms.map(r=><article className="room" key={r.id}><h3>{r.name}</h3><p>Capacity: {r.capacity}</p><p>Location: {r.location}</p></article>)}</div>}
    </section>

    <section className="panel">
      <div className="section-head"><h2>Upcoming bookings</h2><div className="filters">
        <label className="inline">Date<input type="date" value={filterDate} onChange={e=>setFilterDate(e.target.value)}/></label>
        <label className="inline">Room<select value={filterRoom} onChange={e=>setFilterRoom(e.target.value)}><option value="">All rooms</option>{rooms.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
      </div></div>
      {loading ? <p>Loading bookings...</p> : visibleBookings.length===0 ? <p>No upcoming bookings found.</p> :
      <div className="table-wrap"><table><thead><tr><th>Meeting</th><th>Employee</th><th>Room</th><th>Start</th><th>End</th><th>Attendees</th><th>Actions</th></tr></thead>
        <tbody>{visibleBookings.map(b=><tr key={b.id}><td>{b.meeting_title}</td><td>{b.employee_name}</td><td>{b.room.name}</td><td>{new Date(b.start_at).toLocaleString()}</td><td>{new Date(b.end_at).toLocaleString()}</td><td>{b.attendees}</td><td><button className="small secondary" onClick={()=>edit(b)}>Edit</button> <button className="small danger" onClick={()=>cancel(b.id)}>Cancel</button></td></tr>)}</tbody></table></div>}
    </section>
  </main>;
}
function Stat({label,value}) { return <article className="stat"><span>{label}</span><strong>{value ?? '—'}</strong></article>; }

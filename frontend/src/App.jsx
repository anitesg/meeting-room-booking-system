import { useState, useEffect, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import * as THREE from 'three';
import { api } from './api';

const time = d => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayLabel = d => new Date(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };

function useLoad(fn, deps) {
  const [s, set] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let on = true;
    set(x => ({ ...x, loading: true, error: null }));
    fn().then(data => on && set({ data, error: null, loading: false }))
        .catch(e => on && set({ data: null, error: e.message, loading: false }));
    return () => { on = false; };
  }, deps); // eslint-disable-line
  return s;
}

function State({ s, empty, children }) {
  if (s.loading) return <p className="state">Loading…</p>;
  if (s.error) return <p className="state bad">{s.error}. Check that the backend is running, then reload.</p>;
  if (Array.isArray(s.data) && !s.data.length) return <p className="state">{empty}</p>;
  return children;
}

function Timeline({ rooms, bookings }) {
  const H0 = 8, H1 = 20;
  const pct = d => { const x = new Date(d); return Math.min(100, Math.max(0, (x.getHours() + x.getMinutes() / 60 - H0) / (H1 - H0) * 100)); };
  const now = pct(new Date());
  return (
    <div className="tl">
      <div className="tl-row"><div /><div className="tl-axis">
        {Array.from({ length: H1 - H0 + 1 }, (_, i) => <span key={i} style={{ left: `${i / (H1 - H0) * 100}%` }}>{H0 + i}:00</span>)}
      </div></div>
      {rooms.map(r => (
        <div className="tl-row" key={r.id}>
          <div className="tl-name">{r.name}<small>{r.capacity} seats</small></div>
          <div className="tl-track">
            <i className="now" style={{ left: `${now}%` }} />
            {bookings.filter(b => b.room_id === r.id).map(b => {
              const l = pct(b.start_time);
              return <div className="blk" key={b.id} style={{ left: `${l}%`, width: `${pct(b.end_time) - l}%` }}
                title={`${b.title} (${b.employee_name}) ${time(b.start_time)}-${time(b.end_time)}`}>{b.title}</div>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const PATHS = {
  dash: 'M3 12l9-9 9 9M5 10v10h14V10', rooms: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', cal: 'M4 5h16v16H4zM4 10h16M9 3v4M15 3v4',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2', check: 'M5 13l4 4L19 7', plus: 'M12 5v14M5 12h14',
  moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z', user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
  map: 'M9 3L3 5v16l6-2 6 2 6-2V3l-6 2-6-2zM9 3v16M15 5v16', bell: 'M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 004 0', mail: 'M4 6h16v12H4zM4 7l8 6 8-6', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeoff: 'M3 3l18 18M10.6 6.2A9.8 9.8 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.8M6.5 6.9C3.7 8.7 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 004.2 4.2',
};
const Icon = ({ n, s = 18 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[n]} /></svg>
);

function Dashboard({ tick, notify, onChanged }) {
  const st = useLoad(api.stats, [tick]);
  const rooms = useLoad(() => api.rooms(), [tick]);
  const bk = useLoad(() => api.bookings({ date: today() }), [tick]);
  const an = useLoad(api.analytics, [tick]);
  const d = st.data;
  const list = bk.data || [];
  const next = list.filter(b => new Date(b.end_time) > new Date()).slice(0, 5);
  const hrs = id => list.filter(b => b.room_id === id).reduce((s, b) => s + (new Date(b.end_time) - new Date(b.start_time)) / 36e5, 0);
  const cards = d && [
    ['Meeting rooms', d.total_rooms, 'rooms', 'indigo'], ['Bookings today', d.bookings_today, 'cal', 'violet'],
    ['Occupied now', d.occupied, 'clock', 'red'], ['Available now', d.available, 'check', 'green'],
  ];
  return (
    <>
      <NowCard list={list} notify={notify} onChanged={onChanged} />
      <div className="banner">
        <h2>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, here is your office today</h2>
        <p>{d ? `${d.bookings_today} meetings today · ${d.available} of ${d.total_rooms} rooms free right now` : 'Loading today’s numbers…'}</p>
      </div>
      <State s={st}>{d && <div className="stats">{cards.map(([l, v, i, c]) => (
        <div className="stat" key={l}><span className={`chip ${c}`}><Icon n={i} s={20} /></span><div><b>{v}</b>{l}</div></div>
      ))}</div>}</State>
      <div className="cols">
        <section className="panel">
          <h2>Today’s schedule</h2><p className="sub">Each row is a room. The red line is the current time.</p>
          <State s={rooms} empty="No rooms yet.">
            {bk.loading ? <p className="state">Loading…</p> : bk.error ? <p className="state bad">{bk.error}</p>
              : <Timeline rooms={rooms.data} bookings={list} />}
          </State>
        </section>
        <div className="side">
          <section className="panel"><h2>Up next</h2>
            <State s={{ ...bk, data: next }} empty="Nothing else booked today.">
              {next.map(b => <div className="next" key={b.id}><b>{time(b.start_time)}</b>
                <div>{b.title}<small>{b.room_name} · {b.employee_name}</small></div></div>)}
            </State>
          </section>
          <section className="panel"><h2>Room usage today</h2>
            {rooms.data?.map(r => { const h = hrs(r.id); return (
              <div className="use" key={r.id}><span>{r.name}</span><i><u style={{ width: `${Math.min(100, h / 12 * 100)}%` }} /></i><em>{Math.round(h * 10) / 10}h</em></div>
            ); })}
          </section>
        </div>
      </div>
      <section className="panel" style={{ marginTop: 16 }}>
        <h2>Peak hours</h2><p className="sub">When meetings start most often, across all bookings.</p>
        <State s={an}>{an.data && <div className="peak">{Array.from({ length: 12 }, (_, i) => {
          const h = 8 + i, n = an.data.by_hour.find(x => x.h === h)?.n || 0, max = Math.max(1, ...an.data.by_hour.map(x => x.n));
          return <div key={h}><u style={{ height: `${n / max * 80}%` }} title={`${n} bookings`} /><span>{h}</span></div>;
        })}</div>}</State>
        <p className="sub" style={{ margin: '12px 0 0' }}>Busiest rooms: {an.data?.by_room.slice(0, 3).map(r => `${r.name} (${r.n})`).join(', ')}</p>
      </section>
    </>
  );
}

function RoomArt({ r }) {
  if (r.image_url) return <img className="art" src={r.image_url} alt={r.name} />;
  const hue = (r.id * 47) % 360, n = Math.min(r.capacity, 10);
  return (
    <svg className="art" viewBox="0 0 120 80" role="img" aria-label={r.name}>
      <defs><linearGradient id={`g${r.id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={`hsl(${hue} 55% 30%)`} /><stop offset="1" stopColor={`hsl(${(hue + 40) % 360} 60% 45%)`} /></linearGradient></defs>
      <rect width="120" height="80" fill={`url(#g${r.id})`} /><ellipse cx="60" cy="40" rx="20" ry="11" fill="#fff" opacity=".25" />
      {Array.from({ length: n }, (_, i) => { const t = i / n * Math.PI * 2; return <circle key={i} cx={60 + Math.cos(t) * 30} cy={40 + Math.sin(t) * 22} r="4" fill="#fff" opacity=".85" />; })}
    </svg>
  );
}

const AMEN = ['Projector', 'Video conferencing', 'Whiteboard', 'TV screen', 'Mics'];

function RoomPick({ r, best, onPick }) {
  return (
    <div className={`pick ${best ? 'best' : ''}`}>
      <RoomArt r={r} />
      <div>
        <h3>{best && <span className="tag free">Best match</span>} {r.name}</h3>
        <p>Capacity: {r.capacity} people · {r.amenities || 'No extras'}</p>
        {r.missing?.length > 0 && <p className="miss">Missing: {r.missing.join(', ')}</p>}
        <p className="why">{r.reason}</p>
      </div>
      <button className="btn" onClick={() => onPick(r)}>Book this room</button>
    </div>
  );
}

function FindRoom({ onBook }) {
  const [f, setF] = useState({ attendees: 6, date: today(), start: '10:00', end: '11:00', amenities: [] });
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const toggle = a => setF({ ...f, amenities: f.amenities.includes(a) ? f.amenities.filter(x => x !== a) : [...f.amenities, a] });
  const search = async e => {
    e.preventDefault(); setBusy(true); setErr(''); setRes(null);
    try { setRes(await api.recommend({ attendees: f.attendees, amenities: f.amenities.join(','), start_time: `${f.date}T${f.start}`, end_time: `${f.date}T${f.end}` })); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const pick = r => onBook({ room_id: r.id, date: f.date, start: f.start, end: f.end, attendees: +f.attendees });
  return (
    <section className="panel find">
      <h2>Find your best meeting room</h2>
      <p className="sub">Tell us what you need and we will pick the room that fits best.</p>
      <form onSubmit={search}>
        <div className="find-grid">
          <label>Participants<input type="number" min="1" required value={f.attendees} onChange={set('attendees')} /></label>
          <label>Date<input type="date" min={today()} required value={f.date} onChange={set('date')} /></label>
          <label>Start<input type="time" required value={f.start} onChange={set('start')} /></label>
          <label>End<input type="time" required value={f.end} onChange={set('end')} /></label>
        </div>
        <div className="fieldset" style={{ marginBottom: 12 }}><span>Required amenities</span>
          <div className="checks">{AMEN.map(a => <label key={a} className="chk"><input type="checkbox" checked={f.amenities.includes(a)} onChange={() => toggle(a)} />{a}</label>)}</div></div>
        <button className="btn" disabled={busy}>{busy ? 'Searching…' : 'Find best room'}</button>
      </form>
      {err && <p className="state bad" style={{ marginTop: 12 }}>{err}</p>}
      {res && (res.best ? <>
        <RoomPick r={res.best} best onPick={pick} />
        {res.others.length > 0 && <p className="sub" style={{ margin: '14px 0 0' }}>Other good options</p>}
        {res.others.map(r => <RoomPick key={r.id} r={r} onPick={pick} />)}
      </> : <>
        <p className="state" style={{ marginTop: 12 }}>No free room has everything you asked for at that time.{res.partial.length ? ' Closest options:' : ' Try another time or fewer requirements.'}</p>
        {res.partial.map(r => <RoomPick key={r.id} r={r} onPick={pick} />)}
      </>)}
    </section>
  );
}

function RoomModal({ init, onClose, onSaved }) {
  const [f, setF] = useState({ name: init.name || '', capacity: init.capacity || 4, location: init.location || '', amenities: init.amenities || '', image_url: init.image_url || '', needs_approval: !!init.needs_approval, unavailable: !!init.unavailable });
  const [err, setErr] = useState('');
  const canCheckIn = b => { if (b.status !== 'confirmed') return false; const t = Date.now(), st = new Date(b.start_time).getTime(); return t >= st - 6e5 && t <= st + grace * 6e4; };
  const checkIn = async b => { try { await api.checkIn(b.id); notify('Checked in. Enjoy your meeting!'); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault();
    try { await api.saveRoom({ ...f, capacity: +f.capacity }, init.id); onSaved(init.id ? 'Room updated' : 'Room added'); }
    catch (x) { setErr(x.message); }
  };
  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{init.id ? 'Edit room' : 'Add a room'}</h2>
        <label>Room name<input required maxLength={80} value={f.name} onChange={set('name')} /></label>
        <div className="two">
          <label>Seating capacity<input type="number" min="1" required value={f.capacity} onChange={set('capacity')} /></label>
          <label>Location<input required maxLength={120} value={f.location} onChange={set('location')} placeholder="Block A, Floor 2" /></label>
        </div>
        <label>Amenities (comma separated)<input maxLength={200} value={f.amenities} onChange={set('amenities')} placeholder="Projector, Whiteboard" /></label>
        <label>Photo URL (optional, e.g. /rooms/boardroom.jpg)<input maxLength={300} value={f.image_url} onChange={set('image_url')} /></label>
        <label className="chk"><input type="checkbox" checked={f.needs_approval} onChange={e => setF({ ...f, needs_approval: e.target.checked })} />Bookings need admin approval</label>
        <label className="chk"><input type="checkbox" checked={f.unavailable} onChange={e => setF({ ...f, unavailable: e.target.checked })} />Room is unavailable (maintenance or closed)</label>
        {err && <p className="state bad">{err}</p>}
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>Close</button><button className="btn">Save room</button></div>
      </form>
    </div>
  );
}

function QrModal({ r, onClose }) {
  const url = `${location.origin}/#room-${r.id}`;
  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ alignItems: 'center', textAlign: 'center' }}>
        <h2>{r.name}</h2>
        <QRCodeSVG value={url} size={200} marginSize={2} />
        <p className="sub">Print this and stick it on the door. Scanning it opens the booking form for this room.</p>
        <code>{url}</code>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function Rooms({ tick, onBook, notify, onChanged, admin }) {
  const [min, setMin] = useState('');
  const [amenity, setAmenity] = useState('');
  const [search, setSearch] = useState('');
  const [slots, setSlots] = useState({});
  const [edit, setEdit] = useState(null);
  const [qr, setQr] = useState(null);
  const rooms = useLoad(() => api.rooms(min, amenity, search), [min, amenity, search, tick]);
  const st = useLoad(api.stats, [tick]);
  const busy = st.data?.occupied_room_ids || [];
  const findSlot = async id => {
    try { const r = await api.nextSlot(id, 60); setSlots(x => ({ ...x, [id]: r })); }
    catch (e) { setSlots(x => ({ ...x, [id]: { error: e.message } })); }
  };
  const fav = async r => { try { await api.favorite(r.id); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  const del = async r => {
    if (!window.confirm(`Delete ${r.name}?`)) return;
    try { await api.deleteRoom(r.id); notify('Room deleted'); onChanged(); } catch (e) { notify(e.message, 'bad'); }
  };
  return (
    <>
      <FindRoom onBook={onBook} />
      <div className="bar">
        <label>Search<input placeholder="Room name or location" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label>Amenity<select value={amenity} onChange={e => setAmenity(e.target.value)}><option value="">Any</option>
          {['Projector', 'Video conferencing', 'Whiteboard', 'TV screen'].map(a => <option key={a}>{a}</option>)}</select></label>
        <label>Minimum seats<select value={min} onChange={e => setMin(e.target.value)}>
          <option value="">Any size</option>{[4, 8, 12, 16, 20].map(n => <option key={n} value={n}>{n}+</option>)}</select></label>
        {admin && <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEdit({})}>Add room</button>}
      </div>
      <State s={rooms} empty="No room matches. Change the filters or add a room.">
        <div className="list">{rooms.data?.map(r => {
          const sl = slots[r.id];
          return (
            <div className="room" key={r.id}>
              <RoomArt r={r} />
              <div>
                <h3><button className={`star ${r.is_favorite ? 'on' : ''}`} onClick={() => fav(r)} aria-label="Favorite">{r.is_favorite ? '★' : '☆'}</button>{r.name} {r.unavailable ? <span className="tag off">Unavailable</span> : <span className={`tag ${busy.includes(r.id) ? 'busy' : 'free'}`}>{busy.includes(r.id) ? 'Occupied' : 'Free now'}</span>}</h3>
                <p>{r.location} · {r.capacity} seats · {r.amenities || 'No extras'}{r.needs_approval ? ' · Needs approval' : ''}</p>
                {sl && (sl.error ? <p className="slot">{sl.error}</p> : <p className="slot">Next free hour: {dayLabel(sl.start)} {time(sl.start)}–{time(sl.end)}
                  <button className="link" onClick={() => onBook({ room_id: r.id, date: sl.start.slice(0, 10), start: sl.start.slice(11, 16), end: sl.end.slice(11, 16) })}>Book it</button></p>)}
              </div>
              <div className="acts">
                <button className="btn" onClick={() => onBook({ room_id: r.id })}>Book</button>
                <button className="btn ghost" onClick={() => findSlot(r.id)}>Next free slot</button>
                <button className="btn ghost" onClick={() => setQr(r)}>QR code</button>
                {admin && <><button className="btn ghost" onClick={() => setEdit(r)}>Edit</button>
                <button className="btn danger" onClick={() => del(r)}>Delete</button></>}
              </div>
            </div>
          );
        })}</div>
      </State>
      {edit && <RoomModal init={edit} onClose={() => setEdit(null)} onSaved={m => { setEdit(null); notify(m); onChanged(); }} />}
      {qr && <QrModal r={qr} onClose={() => setQr(null)} />}
    </>
  );
}

function exportCsv(rows) {
  const cols = ['id', 'room_name', 'title', 'employee_name', 'employee_email', 'attendees', 'start_time', 'end_time', 'checked_in'];
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `bookings-${today()}.csv`;
  a.click();
}

function Bookings({ tick, onEdit, onChanged, notify, me }) {
  const [date, setDate] = useState('');
  const [room, setRoom] = useState('');
  const [who, setWho] = useState('');
  const [mine, setMine] = useState(false);
  const wl = useLoad(api.waitlist, [tick]);
  const grace = useLoad(api.config, []).data?.grace_minutes ?? 10;
  useNow(15000);
  const decide = async (b, approve) => { try { await api.decide(b.id, approve); notify(approve ? 'Booking approved' : 'Booking rejected'); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  const leave = async id => { try { await api.leaveWaitlist(id); notify('Removed from the waitlist'); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  const rooms = useLoad(() => api.rooms(), []);
  const bk = useLoad(() => api.bookings({ date, room_id: room, employee: who, mine: mine ? 'true' : '' }), [date, room, who, mine, tick]);
  const [err, setErr] = useState('');
  const cancel = async b => {
    if (!window.confirm(`Cancel "${b.title}" in ${b.room_name}?`)) return;
    try { await api.remove(b.id); onChanged(); notify('Booking cancelled'); } catch (e) { setErr(e.message); }
  };
  return (
    <>
      <div className="bar">
        <label className="chk"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />Only my bookings</label>
        <label>Employee<input placeholder="Search name" value={who} onChange={e => setWho(e.target.value)} /></label>
        <label>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>Room<select value={room} onChange={e => setRoom(e.target.value)}>
          <option value="">All rooms</option>{rooms.data?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
        {(date || room || who) && <button className="btn ghost" onClick={() => { setDate(''); setRoom(''); setWho(''); }}>Clear filters</button>}
        <button className="btn ghost" disabled={!bk.data?.length} onClick={() => exportCsv(bk.data)}>Export CSV</button>
        <span className="hint">{date ? `Showing ${dayLabel(date)}` : 'Showing upcoming bookings'}</span>
      </div>
      {err && <p className="state bad">{err}</p>}
      {wl.data?.length > 0 && <section className="panel" style={{ marginBottom: 16 }}><h2>My waitlist</h2>
        {wl.data.map(w => <div className="next" key={w.id}><b>{dayLabel(w.start_time)}</b>
          <div>{w.room_name} · {time(w.start_time)}–{time(w.end_time)}<small>{w.notified ? 'Now free. Book it!' : 'Waiting for a cancellation'}</small></div>
          <button className="btn ghost" onClick={() => leave(w.id)}>Leave</button></div>)}</section>}
      <State s={bk} empty="No bookings match. Book a room to fill this list.">
        <div className="list">{bk.data?.map(b => (
          <div className="item" key={b.id}>
            <div><h3>{b.title}{b.status === 'pending' && <span className="tag busy">Pending approval</span>}</h3>
              <p>{b.room_name} · {b.employee_name} · {b.attendees} attendees</p>
              {(b.equipment || b.invitee_names) && <p>{b.equipment && `Equipment: ${b.equipment}`}{b.equipment && b.invitee_names && ' · '}{b.invitee_names && `Invited: ${b.invitee_names}`}</p>}
              {b.agenda && <p className="agenda">{b.agenda}</p>}<Countdown b={b} grace={grace} /></div>
            <div className="when"><b>{time(b.start_time)}–{time(b.end_time)}</b>{dayLabel(b.start_time)}</div>
            <div className="acts">{b.checked_in ? <span className="tag free">Checked in</span> : canCheckIn(b) && (me.role === 'admin' || b.user_id === me.id) && <button className="btn" onClick={() => checkIn(b)}>Check in</button>}{me.role === 'admin' && b.status === 'pending' && <><button className="btn" onClick={() => decide(b, true)}>Approve</button><button className="btn danger" onClick={() => decide(b, false)}>Reject</button></>}<button className="btn ghost" onClick={() => api.ics(b.id).catch(e => notify(e.message, 'bad'))}>Add to calendar</button>{(me.role === 'admin' || b.user_id === me.id) && <><button className="btn ghost" onClick={() => onEdit(b)}>Edit</button>
              <button className="btn danger" onClick={() => cancel(b)}>Cancel</button></>}</div>
          </div>
        ))}</div>
      </State>
    </>
  );
}

function BookingModal({ init, onClose, onSaved }) {
  const edit = !!init?.id;
  const people = useLoad(api.people, []);
  const me = JSON.parse(localStorage.getItem('user') || 'null');
  const rooms = useLoad(() => api.rooms(), []);
  const [f, setF] = useState(edit
    ? { room_id: init.room_id, employee_name: init.employee_name, employee_email: init.employee_email || '', title: init.title, attendees: init.attendees, agenda: init.agenda || '', equipment: init.equipment ? init.equipment.split(', ') : [], invitees: init.invitee_ids || [],
        date: init.start_time.slice(0, 10), start: init.start_time.slice(11, 16), end: init.end_time.slice(11, 16) }
    : { room_id: init?.room_id || '', employee_name: '', employee_email: '', title: '', attendees: init?.attendees || 2, date: init?.date || today(), start: init?.start || '', end: init?.end || '', repeat_weeks: 0, agenda: '', equipment: [], invitees: [] });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(edit ? init.employee_email || '' : '');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [mailMsg, setMailMsg] = useState('');
  const isOk = true;
  const sendCode = async () => {
    setMailMsg('');
    try { await api.sendCode(f.employee_email); setCodeSent(true); setMailMsg('Code sent. Check your inbox. It is valid for 10 minutes.'); }
    catch (x) { setMailMsg(x.message); }
  };
  const verify = async () => {
    try { await api.verify(f.employee_email, code); setVerified(f.employee_email); setMailMsg(''); }
    catch (x) { setMailMsg(x.message); }
  };
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const joinWait = async () => {
    try { await api.joinWaitlist({ room_id: +f.room_id, start_time: `${f.date}T${f.start}`, end_time: `${f.date}T${f.end}` }); onSaved({ waitlisted: true }); }
    catch (x) { setErr(x); }
  };
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const res = await api.save({ agenda: f.agenda, equipment: f.equipment, invitees: f.invitees, repeat_weeks: edit ? 0 : +f.repeat_weeks || 0, room_id: +f.room_id, employee_name: f.employee_name, employee_email: f.employee_email, title: f.title, attendees: +f.attendees,
        start_time: `${f.date}T${f.start}`, end_time: `${f.date}T${f.end}` }, edit ? init.id : null);
      onSaved(res);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  };
  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>{edit ? 'Edit booking' : 'Book a room'}</h2>
        <label>Meeting title<input required maxLength={120} value={f.title} onChange={set('title')} /></label>
        
        <div className="two">
          <label>Room<select required value={f.room_id} onChange={set('room_id')}>
            <option value="" disabled>Choose a room</option>
            {rooms.data?.map(r => <option key={r.id} value={r.id}>{r.name} ({r.capacity} seats)</option>)}
          </select></label>
          <label>Attendees<input type="number" min="1" required value={f.attendees} onChange={set('attendees')} /></label>
        </div>
        <div className="two">
          <label>Date<input type="date" required min={today()} value={f.date} onChange={set('date')} /></label>
          <div className="two">
            <label>Start<input type="time" required value={f.start} onChange={set('start')} /></label>
            <label>End<input type="time" required value={f.end} onChange={set('end')} /></label>
          </div>
        </div>
        <label>Agenda or notes (optional)<textarea rows={3} maxLength={1000} value={f.agenda} onChange={set('agenda')} placeholder="What will you discuss?" /></label>
        <div className="fieldset"><span>Equipment requests (an admin must approve these)</span>
          <div className="checks">{EQUIP.map(x => <label key={x} className="chk"><input type="checkbox" checked={f.equipment.includes(x)}
            onChange={() => setF({ ...f, equipment: f.equipment.includes(x) ? f.equipment.filter(y => y !== x) : [...f.equipment, x] })} />{x}</label>)}</div></div>
        <div className="fieldset"><span>Invite colleagues</span>
          <select value="" onChange={e => e.target.value && setF({ ...f, invitees: [...f.invitees, +e.target.value] })}>
            <option value="">Add a person…</option>
            {people.data?.filter(p => !f.invitees.includes(p.id) && p.id !== me?.id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <div className="chips">{f.invitees.map(id => <span className="chipx" key={id}>{people.data?.find(p => p.id === id)?.name || id}
            <button type="button" aria-label="Remove" onClick={() => setF({ ...f, invitees: f.invitees.filter(y => y !== id) })}>×</button></span>)}</div></div>
        {!edit && <label>Repeat<select value={f.repeat_weeks} onChange={set('repeat_weeks')}><option value={0}>Does not repeat</option>{[4, 8, 12].map(n => <option key={n} value={n}>Weekly, {n} more weeks</option>)}</select></label>}
        {err && <div className="state bad">{err.message}
          {err.status === 409 && <div className="alts"><button type="button" className="btn ghost" onClick={joinWait}>Join the waitlist for this slot</button></div>}
          {err.alternatives?.length > 0 && <div className="alts"><span>Free at this time:</span>
            {err.alternatives.map(r => <button type="button" className="btn ghost" key={r.id}
              onClick={() => { setF({ ...f, room_id: r.id }); setErr(null); }}>{r.name} · {r.capacity} seats</button>)}
          </div>}
        </div>}
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>Close</button>
          <button className="btn" disabled={busy || !isOk} title={isOk ? '' : 'Verify your email first'}>{busy ? 'Saving…' : edit ? 'Save changes' : 'Book room'}</button></div>
      </form>
    </div>
  );
}

function Calendar({ tick, onBook, onEdit }) {
  const rooms = useLoad(() => api.rooms(), []);
  const [room, setRoom] = useState('');
  const [off, setOff] = useState(0);
  const rid = room || rooms.data?.[0]?.id;
  const iso = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7) + off * 7);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon); d.setDate(d.getDate() + i); return d; });
  const bk = useLoad(() => rid ? api.bookings({ room_id: rid, date_from: iso(days[0]), date_to: iso(days[6]) }) : Promise.resolve([]), [rid, off, tick]);
  const H0 = 8, H1 = 20, HH = 44, pad = n => String(n).padStart(2, '0');
  const pos = d => { const x = new Date(d); return (x.getHours() + x.getMinutes() / 60 - H0) * HH; };
  const [drag, setDrag] = useState(null);
  const slot = e => Math.max(0, Math.min((H1 - H0) * 2 - 1, Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / (HH / 2))));
  const down = (e, d) => { e.preventDefault(); setDrag({ d, a: slot(e), b: slot(e) }); };
  const move = (e, d) => { if (drag && iso(drag.d) === iso(d)) setDrag({ ...drag, b: slot(e) }); };
  useEffect(() => {
    if (!drag) return;
    const up = () => {
      const lo = Math.min(drag.a, drag.b), hi = Math.max(drag.a, drag.b) + 1, t = n => `${pad(H0 + Math.floor(n / 2))}:${n % 2 ? '30' : '00'}`;
      onBook({ room_id: rid, date: iso(drag.d), start: t(lo), end: t(hi) });
      setDrag(null);
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  });
  return (
    <>
      <div className="bar">
        <label>Room<select value={rid || ''} onChange={e => setRoom(e.target.value)}>
          {rooms.data?.map(r => <option key={r.id} value={r.id}>{r.name} ({r.capacity} seats)</option>)}</select></label>
        <button className="btn ghost" onClick={() => setOff(off - 1)}>Previous week</button>
        <button className="btn ghost" onClick={() => setOff(0)}>This week</button>
        <button className="btn ghost" onClick={() => setOff(off + 1)}>Next week</button>
        <span className="hint">Drag across free time to book it. Click a meeting to edit it.</span>
      </div>
      {bk.error && <p className="state bad">{bk.error}</p>}
      <div className="panel cal">
        <div className="cal-head"><div />{days.map(d => <div key={+d} className={iso(d) === iso(new Date()) ? 'td' : ''}>{dayLabel(d)}</div>)}</div>
        <div className="cal-body">
          <div className="cal-hours">{Array.from({ length: H1 - H0 }, (_, i) => <span key={i} style={{ height: HH }}>{pad(H0 + i)}:00</span>)}</div>
          {days.map(d => (
            <div className="cal-col" key={+d} style={{ height: (H1 - H0) * HH }} onMouseDown={e => down(e, d)} onMouseMove={e => move(e, d)}>{drag && iso(drag.d) === iso(d) && <div className="cal-sel" style={{ top: Math.min(drag.a, drag.b) * HH / 2, height: (Math.abs(drag.a - drag.b) + 1) * HH / 2 }} />}
              {bk.data?.filter(b => iso(new Date(b.start_time)) === iso(d)).map(b => (
                <div className="cal-ev" key={b.id} style={{ top: pos(b.start_time), height: Math.max(20, pos(b.end_time) - pos(b.start_time)) }}
                  onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onEdit(b); }}><b>{b.title}</b>{time(b.start_time)}–{time(b.end_time)}</div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function useNow(ms = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setN(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return n;
}
const fmtLeft = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${String(m).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

function Countdown({ b, grace }) {
  const now = useNow();
  const st = new Date(b.start_time).getTime(), en = new Date(b.end_time).getTime();
  if (b.status !== 'confirmed' || now >= en) return null;
  if (b.checked_in) return <span className="cd on">Ends in {fmtLeft(en - now)}</span>;
  if (now < st - 6e5) return <span className="cd">Starts in {fmtLeft(st - now)}</span>;
  if (now < st + grace * 6e4) return <span className="cd warn">Check in within {fmtLeft(st + grace * 6e4 - now)} or the room is released</span>;
  return <span className="cd warn">Releasing the room…</span>;
}

function NowCard({ list, notify, onChanged }) {
  const me = JSON.parse(localStorage.getItem('user') || 'null');
  const grace = useLoad(api.config, []).data?.grace_minutes ?? 10;
  const now = useNow();
  const b = list.find(x => x.user_id === me?.id && x.status === 'confirmed' && now < new Date(x.end_time).getTime() && now >= new Date(x.start_time).getTime() - 6e5);
  if (!b) return null;
  const canIn = !b.checked_in && now <= new Date(b.start_time).getTime() + grace * 6e4;
  const go = async () => { try { await api.checkIn(b.id); notify('Checked in. Enjoy your meeting!'); onChanged(); } catch (e) { notify(e.message, 'bad'); } };
  return (
    <div className={`nowcard ${b.checked_in ? 'in' : 'wait'}`}>
      <div><small>{b.checked_in ? 'Your meeting is in progress' : 'Your meeting is about to start'}</small>
        <h3>{b.title} · {b.room_name}</h3><p>{time(b.start_time)}–{time(b.end_time)}</p><Countdown b={b} grace={grace} /></div>
      {canIn && <button className="btn" onClick={go}>Check in</button>}
    </div>
  );
}

const SLOTS = [[40, 320, 260, 200], [710, 40, 250, 170], [460, 40, 240, 170], [310, 320, 200, 200], [520, 320, 200, 200], [40, 40, 200, 170], [250, 40, 200, 170]];
const pad2 = n => String(n).padStart(2, '0');

function FloorMap({ tick, onBook }) {
  const [date, setDate] = useState(today());
  const [clock, setClock] = useState(() => new Date().toTimeString().slice(0, 5));
  const [live, setLive] = useState(true);
  const [sel, setSel] = useState(null);
  const rooms = useLoad(() => api.rooms(), [tick]);
  const bk = useLoad(() => api.bookings({ date }), [date, tick]);
  useEffect(() => {
    if (!live) return;
    const i = setInterval(() => { setDate(today()); setClock(new Date().toTimeString().slice(0, 5)); }, 30000);
    return () => clearInterval(i);
  }, [live]);
  const goNow = () => { setLive(true); setDate(today()); setClock(new Date().toTimeString().slice(0, 5)); };
  const at = new Date(`${date}T${clock}:00`);
  const list = bk.data || [];
  const info = r => {
    const mine = list.filter(b => b.room_id === r.id);
    const cur = mine.find(b => new Date(b.start_time) <= at && new Date(b.end_time) > at);
    const next = mine.find(b => new Date(b.start_time) > at);
    return { mine, cur, next, status: r.unavailable ? 'off' : cur ? 'busy' : 'free' };
  };
  const sorted = [...(rooms.data || [])].sort((a, b) => b.capacity - a.capacity || a.name.localeCompare(b.name));
  const slots = [...SLOTS].sort((a, b) => b[2] * b[3] - a[2] * a[3]);
  const placed = sorted.map((r, i) => i < slots.length ? { r, x: slots[i][0], y: slots[i][1], w: slots[i][2], h: slots[i][3] }
    : { r, x: 40 + ((i - slots.length) % 4) * 235, y: 560 + Math.floor((i - slots.length) / 4) * 140, w: 215, h: 120 });
  const H = 560 + (sorted.length > slots.length ? 20 + Math.ceil((sorted.length - slots.length) / 4) * 140 : 0);
  const room = sorted.find(r => r.id === sel);
  const ri = room && info(room);
  const bookIt = () => {
    let [h, m] = clock.split(':').map(Number);
    m = Math.ceil(m / 15) * 15; if (m === 60) { h += 1; m = 0; }
    if (h < 8) { h = 8; m = 0; }
    const eh = Math.min(20, h + 1);
    onBook({ room_id: room.id, date, start: `${pad2(h)}:${pad2(m)}`, end: `${pad2(eh)}:${pad2(m)}` });
  };
  const label = (r, i) => i.status === 'off' ? 'Unavailable' : i.status === 'busy' ? `Busy until ${time(i.cur.end_time)}` : i.next ? `Free until ${time(i.next.start_time)}` : 'Free all day';
  return (
    <State s={rooms} empty="No rooms yet. An admin can add rooms on the Rooms page.">
      <div className="bar">
        <label>Date<input type="date" value={date} onChange={e => { setLive(false); setDate(e.target.value); }} /></label>
        <label>Time<input type="time" value={clock} onChange={e => { setLive(false); setClock(e.target.value); }} /></label>
        <button className={`btn ${live ? '' : 'ghost'}`} onClick={goNow}>{live ? 'Live (now)' : 'Back to now'}</button>
        <div className="fm-legend"><span><i className="free" />Available</span><span><i className="busy" />Occupied</span><span><i className="off" />Unavailable</span></div>
      </div>
      {bk.error && <p className="state bad">{bk.error}</p>}
      <div className="fm">
        <div className="panel fm-map">
          <svg viewBox={`0 0 1000 ${H}`} className="fm-svg" role="img" aria-label="Office floor plan">
            <defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#e5e7eb" /><line x1="0" y1="0" x2="0" y2="8" stroke="#9ca3af" strokeWidth="2" /></pattern></defs>
            <rect x="10" y="10" width="980" height={H - 20} rx="20" className="fm-wall" />
            <rect x="40" y="225" width="920" height="80" rx="10" className="fm-corridor" /><text x="500" y="271" className="fm-deco">CORRIDOR</text>
            {[[730, 320, 110, 95, 'Pantry'], [850, 320, 110, 95, 'Restrooms'], [730, 425, 230, 95, 'Reception']].map(([x, y, w, h, t]) => (
              <g key={t}><rect x={x} y={y} width={w} height={h} rx="10" className="fm-block" /><text x={x + w / 2} y={y + h / 2 + 5} className="fm-deco">{t}</text></g>))}
            {placed.map(({ r, x, y, w, h }) => {
              const i = info(r);
              return (
                <g key={r.id} className={`fm-room ${i.status} ${sel === r.id ? 'sel' : ''}`} tabIndex={0} role="button" aria-label={`${r.name}, ${r.capacity} seats, ${label(r, i)}`}
                  onClick={() => setSel(r.id)} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setSel(r.id)}>
                  <rect x={x} y={y} width={w} height={h} rx="14" fill={i.status === 'off' ? 'url(#hatch)' : undefined} />
                  <text x={x + 16} y={y + 34} className="n">{r.name}</text>
                  <text x={x + 16} y={y + 58} className="s">{r.capacity} seats</text>
                  <text x={x + 16} y={y + 82} className="t">{label(r, i)}</text>
                  {Array.from({ length: Math.min(r.capacity, 12) }, (_, k) => <circle key={k} cx={x + 20 + k * 17} cy={y + h - 20} r="5" className="dot" />)}
                </g>
              );
            })}
          </svg>
        </div>
        <aside className="panel fm-panel">
          {!room ? <p className="sub">Click a room on the map to see its capacity, amenities and bookings.</p> : <>
            <h2>{room.name} <span className={`tag ${ri.status}`}>{ri.status === 'off' ? 'Unavailable' : ri.status === 'busy' ? 'Occupied' : 'Available'}</span></h2>
            <p className="sub">{room.location} · {room.capacity} seats{room.needs_approval ? ' · needs approval' : ''}</p>
            <div className="chips">{(room.amenities || '').split(',').map(a => a.trim()).filter(Boolean).map(a => <span className="chipx" key={a}>{a}</span>)}</div>
            {ri.cur ? <div className="fm-now busy"><b>In use: {ri.cur.title}</b>
              <p>{ri.cur.employee_name} · {time(ri.cur.start_time)}–{time(ri.cur.end_time)} · {ri.cur.attendees} attendees</p>{ri.cur.agenda && <p className="agenda">{ri.cur.agenda}</p>}</div>
              : <div className={`fm-now ${ri.status}`}><b>{ri.status === 'off' ? 'Not bookable right now' : `Free at ${clock}`}</b>{ri.status !== 'off' && <p>{label(room, ri)}</p>}</div>}
            <h3>Bookings on {dayLabel(date)}</h3>
            {ri.mine.length ? ri.mine.map(b => <div className="next" key={b.id}><b>{time(b.start_time)}</b><div>{b.title}<small>{b.employee_name} · until {time(b.end_time)}{b.status === 'pending' ? ' · pending approval' : ''}</small></div></div>)
              : <p className="sub">No bookings this day.</p>}
            <button className="btn" style={{ marginTop: 14 }} disabled={room.unavailable} onClick={bookIt}>Book this room</button>
          </>}
        </aside>
      </div>
    </State>
  );
}

const TITLES = { map: 'Floor map', users: 'Users', activity: 'Activity log', dashboard: 'Dashboard', calendar: 'Calendar', rooms: 'Meeting rooms', bookings: 'Bookings' };

function Bell() {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState({ items: [], unread: 0 });
  const load = () => api.notifications().then(setN).catch(() => {});
  useEffect(() => { load(); const i = setInterval(load, 30000); return () => clearInterval(i); }, []);
  const toggle = async () => { const o = !open; setOpen(o); if (o && n.unread) { await api.readAll(); setTimeout(load, 2500); } };
  return (
    <div className="bell">
      <button className="iconbtn" onClick={toggle} aria-label="Notifications"><Icon n="bell" />{n.unread > 0 && <i>{n.unread}</i>}</button>
      {open && <div className="bell-pop"><h3>Notifications</h3>
        {n.items.length ? n.items.map(x => <div key={x.id} className={x.is_read ? '' : 'unread'}>{x.message}<small>{dayLabel(x.created_at)} {time(x.created_at)}</small></div>)
          : <p className="sub">Nothing yet. Updates about your bookings and waitlist appear here.</p>}</div>}
    </div>
  );
}

function Shell({ user, onLogout }) {
  const [tab, setTab] = useState('dashboard');
  const [modal, setModal] = useState(null);
  const [tick, setTick] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [pw, setPw] = useState(false);
  const notify = (m, k = 'ok') => { const id = Math.random(); setToasts(t => [...t, { id, m, k }]); setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4500); };
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const refresh = () => setTick(t => t + 1);
  useEffect(() => { const m = location.hash.match(/^#room-(\d+)$/); if (m) { setModal({ room_id: +m[1] }); history.replaceState(null, '', location.pathname); } }, []);
  useEffect(() => { const i = setInterval(refresh, 60000); return () => clearInterval(i); }, []);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  return (
    <div className="shell">
      <aside>
        <div className="logo"><span>R</span>Room Board</div>
        <nav>{[['dashboard', 'dash'], ['calendar', 'cal'], ['rooms', 'rooms'], ['map', 'map'], ['bookings', 'list'], ...(user.role === 'admin' ? [['users', 'user'], ['activity', 'clock']] : [])].map(([k, i]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon n={i} />{TITLES[k]}</button>)}</nav>
        <button className="theme" onClick={() => setDark(!dark)}><Icon n="moon" />{dark ? 'Light mode' : 'Dark mode'}</button>
        <div className="me"><b>{user.name}</b><small>{user.role}</small></div>
        <button onClick={() => setPw(true)}><Icon n="user" />Change password</button>
        <button onClick={onLogout}><Icon n="check" />Log out</button>
      </aside>
      <div className="main">
        <div className="top">
          <div><h1>{TITLES[tab]}</h1><p>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
          <div className="top-r"><Bell /><button className="btn" onClick={() => setModal({})}><Icon n="plus" s={16} /> New booking</button></div>
        </div>
        <main>
          {tab === 'dashboard' && <Dashboard tick={tick} notify={notify} onChanged={refresh} />}
          {tab === 'calendar' && <Calendar tick={tick} onBook={setModal} onEdit={setModal} />}
          {tab === 'map' && <FloorMap tick={tick} onBook={setModal} />}
          {tab === 'rooms' && <Rooms tick={tick} onBook={setModal} notify={notify} onChanged={refresh} admin={user.role === 'admin'} />}
          {tab === 'bookings' && <Bookings tick={tick} onEdit={setModal} onChanged={refresh} notify={notify} me={user} />}
          {tab === 'users' && <Users me={user} notify={notify} />}
          {tab === 'activity' && <Activity />}
        </main>
      </div>
      {modal && <BookingModal init={modal} onClose={() => setModal(null)} onSaved={res => { setModal(null); refresh(); notify(res?.created !== undefined && res.status === 'pending' ? 'Sent for admin approval. You will be notified.' : res?.waitlisted ? 'Added to the waitlist. We will notify you when it is free.' : (res?.created === undefined ? 'Booking updated' : res.created > 1 ? `${res.created} bookings created` : 'Booking confirmed') + (res?.skipped?.length ? `, skipped ${res.skipped.map(x => x.date).join(', ')} (conflicts)` : '')); }} />}
      {pw && <PasswordModal onClose={() => setPw(false)} notify={notify} />}
      <div className="toasts">{toasts.map(t => <div key={t.id} className={`toast ${t.k}`}>{t.m}</div>)}</div>
    </div>
  );
}


function Users({ me, notify }) {
  const [n, setN] = useState(0);
  const us = useLoad(api.users, [n]);
  const change = async (u, role) => { try { await api.setRole(u.id, role); notify('Role updated'); setN(n + 1); } catch (e) { notify(e.message, 'bad'); } };
  return (
    <State s={us} empty="No users yet.">
      <div className="list">{us.data?.map(u => (
        <div className="item" key={u.id}>
          <div><h3>{u.name} {u.id === me.id && <span className="tag free">You</span>}</h3><p>{u.email} · joined {dayLabel(u.created_at)}</p></div>
          <div />
          <select value={u.role} disabled={u.id === me.id} onChange={e => change(u, e.target.value)}><option>employee</option><option>admin</option></select>
        </div>
      ))}</div>
    </State>
  );
}

function Activity() {
  const a = useLoad(api.activity, []);
  return (
    <State s={a} empty="No activity yet.">
      <div className="list">{a.data?.map(x => (
        <div className="item" key={x.id}>
          <div><h3>{x.action}</h3><p>{x.detail}</p></div>
          <div className="when"><b>{x.actor}</b>{dayLabel(x.at)} {time(x.at)}</div><div />
        </div>
      ))}</div>
    </State>
  );
}

function PasswordModal({ onClose, notify }) {
  const [f, setF] = useState({ current: '', next: '' });
  const [err, setErr] = useState('');
  const submit = async e => {
    e.preventDefault();
    try { await api.password(f.current, f.next); notify('Password changed'); onClose(); } catch (x) { setErr(x.message); }
  };
  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit}>
        <h2>Change password</h2>
        <label>Current password<input type="password" required value={f.current} onChange={e => setF({ ...f, current: e.target.value })} /></label>
        <label>New password (8+ characters)<input type="password" required minLength={8} value={f.next} onChange={e => setF({ ...f, next: e.target.value })} /></label>
        {err && <p className="state bad">{err}</p>}
        <div className="acts"><button type="button" className="btn ghost" onClick={onClose}>Close</button><button className="btn">Save</button></div>
      </form>
    </div>
  );
}

const EQUIP = ['Catering', 'Extra chairs', 'Projector setup', 'Video call setup'];

function CssScene() {
  return (
    <div className="au-scene" aria-hidden="true">
          <div className="s-floor" />
          <div className="s-cube"><i /><i /><i /><i /><i /><i /></div>
          <div className="s-card c1"><small>Live availability</small><b>See free rooms instantly</b></div>
          <div className="s-card c2"><small>Sprint planning · 14:00</small><b>Bhaskara</b><span className="s-tag">Booked</span></div>
          <div className="s-card c3"><small>No double bookings</small><b>Try Raman · 8 seats</b></div>
          <div className="s-card c4"><small>Smart reminders</small><b>Starts in 15 min</b></div>
        </div>
  );
}

function Room3D({ fallback }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !el.clientWidth) return;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFailed(true); return; }
    const W = el.clientWidth, H = el.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setSize(W, H); renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(5, 9, 5); sun.castShadow = true; scene.add(sun);
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, ...o });
    const box = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; scene.add(o); return o; };
    box(10, 0.2, 8, mat(0x1b2547), 0, -0.1, 0);
    const glass = mat(0x9db4ff, { transparent: true, opacity: 0.22 });
    box(10, 3, 0.1, glass, 0, 1.5, -4); box(0.1, 3, 8, glass, -5, 1.5, 0);
    box(3.4, 1.7, 0.1, mat(0x0b1020, { emissive: 0x3b5bdb, emissiveIntensity: 0.7 }), 0, 1.9, -3.9);
    box(4.4, 0.15, 2.1, mat(0xf2f4fa), 0, 1, 0);
    [-1.9, 1.9].forEach(x => [-0.8, 0.8].forEach(z => box(0.15, 1, 0.15, mat(0x3b5bdb), x, 0.5, z)));
    const chair = mat(0x4c6ef5);
    for (let i = 0; i < 6; i++) { const side = i < 3 ? 1 : -1, x = (i % 3 - 1) * 1.4; box(0.8, 0.12, 0.8, chair, x, 0.6, side * 1.7); box(0.8, 0.9, 0.1, chair, x, 1.05, side * 2.15); }
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 24), mat(0x10b981, { emissive: 0x10b981, emissiveIntensity: 0.8 }));
    scene.add(orb);
    let mx = 0, raf;
    const onMove = e => { mx = e.clientX / window.innerWidth - 0.5; };
    window.addEventListener('mousemove', onMove);
    const tick = t => {
      const a = 0.75 + Math.sin(t / 2500) * 0.45 + mx * 0.6;
      cam.position.set(Math.cos(a) * 11, 6.5, Math.sin(a) * 11); cam.lookAt(0, 1, 0);
      orb.position.set(0, 1.7 + Math.sin(t / 600) * 0.12, 0);
      renderer.render(scene, cam); raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('mousemove', onMove); renderer.dispose(); renderer.domElement.remove(); };
  }, []);
  if (failed) return fallback;
  return <div className="au-3d" ref={ref} aria-hidden="true"></div>;
}

const Field = ({ icon, children }) => <div className="au-field"><Icon n={icon} s={18} />{children}</div>;

function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [ok, setOk] = useState('');
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const reg = mode === 'register';
  const verified = ok && ok === f.email.toLowerCase();
  const pw = f.password;
  const score = [pw.length >= 8, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^\w\s]/.test(pw)].filter(Boolean).length;
  const run = async fn => { setBusy(true); setMsg(''); try { await fn(); } catch (x) { setMsg(x.message); } finally { setBusy(false); } };
  const sendCode = () => run(async () => { const r = await api.sendCode(f.email); setSent(true);
    setNote(r.real ? `Code sent to ${f.email}. Check your inbox and the spam folder.` : `Test mode: the code went to the local Mailpit inbox (http://localhost:8025), not to ${f.email}. Add your SMTP details to the .env file to send real emails.`); });
  const verify = () => run(async () => { await api.verify(f.email, code); setOk(f.email.toLowerCase()); });
  const submit = e => {
    e.preventDefault();
    run(async () => {
      const r = reg ? await api.register(f) : await api.login(f.email, f.password);
      localStorage.setItem('token', r.token); localStorage.setItem('user', JSON.stringify(r.user)); onAuth(r.user);
    });
  };
  const pick = m => { setMode(m); setMsg(''); };
  const root = useRef(null);
  const move = e => {
    root.current.style.setProperty('--mx', (e.clientX / window.innerWidth - 0.5).toFixed(3));
    root.current.style.setProperty('--my', (e.clientY / window.innerHeight - 0.5).toFixed(3));
  };
  return (
    <div className="au" ref={root} onMouseMove={move}>
      <div className="au-hero">
        <div className="au-brand"><span>R</span>Room Board</div>
        <h1>Book the right room in seconds.</h1>
        <Room3D fallback={<CssScene />} />
      </div>
      <form className="au-card" onSubmit={submit}>
        <div className="au-tabs">
          <button type="button" className={reg ? '' : 'on'} onClick={() => pick('login')}>Log in</button>
          <button type="button" className={reg ? 'on' : ''} onClick={() => pick('register')}>Register</button>
        </div>
        <h2>{reg ? 'Create your account' : 'Welcome back'}</h2>
        <p className="sub">{reg ? 'Verify your email, then choose a password.' : 'Log in to see rooms and manage your bookings.'}</p>
        {reg && <div className="au-steps"><span className={verified ? 'done' : 'on'}>1. Verify email</span><span className={verified ? 'on' : ''}>2. Set password</span></div>}
        {reg && <label>Full name<Field icon="user"><input required maxLength={80} placeholder="Enter your full name" value={f.name} onChange={set('name')} /></Field></label>}
        <label>Email address<Field icon="mail"><input type="email" required maxLength={120} placeholder="you@company.com" value={f.email}
          onChange={e => { set('email')(e); setSent(false); }} /></Field></label>
        {reg && !verified && <div className="verify">
          <button type="button" className="btn ghost" disabled={busy || !/^\S+@\S+\.\S+$/.test(f.email)} onClick={sendCode}>{sent ? 'Send a new code' : 'Send verification code'}</button>
          {sent && <><input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
            <button type="button" className="btn" disabled={busy || code.length !== 6} onClick={verify}>Verify</button></>}
        </div>}
        {reg && verified && <p className="okmail">Email verified</p>}
        {(!reg || verified) && <label>Password{reg && ' (8+ characters)'}<Field icon="lock">
          <input type={show ? 'text' : 'password'} required minLength={reg ? 8 : 1} placeholder="Enter your password" value={f.password} onChange={set('password')} />
          <button type="button" className="au-eye" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}><Icon n={show ? 'eyeoff' : 'eye'} s={18} /></button>
        </Field></label>}
        {reg && verified && f.password && <div className="au-str">{[0, 1, 2, 3].map(i => <i key={i} style={{ background: i < score ? ['#ef4444', '#f59e0b', '#84cc16', '#10b981'][score - 1] : undefined }} />)}
          <span>{['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score]}</span></div>}
        {msg && <p className="state bad">{msg}</p>}
        {note && !msg && reg && !verified && <p className="state">{note}</p>}
        <button className="btn" disabled={busy || (reg && !verified)}>{busy ? 'Please wait…' : reg ? 'Create account' : 'Log in'}</button>
        {!reg && <div className="au-demo"><span>Try a demo account:</span>
          <button type="button" className="au-chip" onClick={() => setF({ ...f, email: 'admin@roomboard.com', password: 'admin123' })}>Admin</button>
          <button type="button" className="au-chip" onClick={() => setF({ ...f, email: 'employee@roomboard.com', password: 'employee123' })}>Employee</button></div>}
      </form>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } });
  const logout = () => { localStorage.removeItem('token'); localStorage.removeItem('user'); setUser(null); };
  if (!user || !localStorage.getItem('token')) return <AuthScreen onAuth={setUser} />;
  return <Shell user={user} onLogout={logout} />;
}

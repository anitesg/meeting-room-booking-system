import { useState, useEffect } from 'react';
import { api } from './api';
import './App.css';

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
  moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
};
const Icon = ({ n, s = 18 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[n]} /></svg>
);

 function Dashboard({ tick }) {
  const st = useLoad(api.stats, [tick]);
  const rooms = useLoad(() => api.rooms(), [tick]);
  const bk = useLoad(() => api.bookings({ date: today() }), [tick]);
  const an = useLoad(api.analytics, [tick]);
  const d = st.data;
  const list = bk.data || [];
const now = new Date();

// Show only currently running and upcoming meetings
const visibleBookings = list.filter(
  b => new Date(b.end_time) > now
);

const next = visibleBookings.slice(0, 5);
  const hrs = id => list.filter(b => b.room_id === id).reduce((s, b) => s + (new Date(b.end_time) - new Date(b.start_time)) / 36e5, 0);
  const cards = d && [
    ['Meeting rooms', d.total_rooms, 'rooms', 'indigo'], ['Bookings today', d.bookings_today, 'cal', 'violet'],
    ['Occupied now', d.occupied, 'clock', 'red'], ['Available now', d.available, 'check', 'green'],
  ];
  return (
    <>
      <State s={st}>{d && <div className="stats">{cards.map(([l, v, i, c]) => (
        <div className="stat" key={l}><span className={`chip ${c}`}><Icon n={i} s={20} /></span><div><b>{v}</b>{l}</div></div>
      ))}</div>}</State>
      <div className="cols">
        <section className="panel">
          <h2>Today’s schedule</h2><p className="sub">Each row is a room. The red line is the current time.</p>
          <State s={rooms} empty="No rooms yet.">
            {bk.loading ? <p className="state">Loading…</p> : bk.error ? <p className="state bad">{bk.error}</p>
              : <Timeline rooms={rooms.data} bookings={visibleBookings} />}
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
const ROOM_IMAGES = [
  'https://glass-kouji.com/wp-content/uploads/2024/07/4608a067069f5e9bc97a808743f23b3e-1-1024x576.jpeg',
  'https://news-images.dhan.co/neueon-corporation-limited-incorporates-wholly-owned-subsidiary-neueon-enterprises-limited.jpg',
  'https://service.union-tec.jp/ctsimg/cash/resize/652/3/1500/960/max/0/90/1722423578w1500h960maxCID652_3.jpg',
  'https://assets-global.website-files.com/5dcc3c9de62de1d08d4ab783/5f2ae31b63df37ce3f266cec_LAR_PRISMA-30.jpg',
  'https://images.rawpixel.com/image_social_landscape/cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDI0LTEwL3Jhd3BpeGVsb2ZmaWNlNV9taW5pbWFsX3JlYWxfcGhvdG9fb2ZfbWVldGluZ19yb29tX2ludGVyaW9yX19iaV9lMTI3Nzk0YS0wMmQ2LTQwMDAtOTdhNi01NzhjYjI2MjlhNjJfMS5qcGc.jpg',
  'https://www.kaigishitu.com/meeting-hacks/images/2017/08/kaigishitsu_main1.jpg'
];


function Rooms({ tick, onBook }) {
  const [min, setMin] = useState('');
  const [amenity, setAmenity] = useState('');
  const [search, setSearch] = useState('');
  const [slots, setSlots] = useState({});
  const [expandedRoom, setExpandedRoom] = useState(null);

  const rooms = useLoad(() => api.rooms(min, amenity), [min, amenity, tick]);
  const st = useLoad(api.stats, [tick]);
  const busy = st.data?.occupied_room_ids || [];

  const findSlot = async id => {
    try {
      const r = await api.nextSlot(id, 60);
      setSlots(x => ({ ...x, [id]: r }));
    } catch (e) {
      setSlots(x => ({ ...x, [id]: { error: e.message } }));
    }
  };

  const filteredRooms = (rooms.data || []).filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    (r.location || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="dashboard-scenic-bg">
      <div className="rooms-heading">
        <div>
          <h2>Find your perfect meeting space</h2>
          <p>Explore rooms, check availability and reserve your space.</p>
        </div>
        <span className="room-count">
          {filteredRooms.length} rooms available in directory
        </span>
      </div>

      <div className="room-filters">
        <input
          className="room-search"
          placeholder="Search room name or location..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <select value={amenity} onChange={e => setAmenity(e.target.value)}>
          <option value="">All amenities</option>
          {['Projector', 'Video conferencing', 'Whiteboard', 'TV screen'].map(a =>
            <option key={a} value={a}>{a}</option>
          )}
        </select>

        <select value={min} onChange={e => setMin(e.target.value)}>
          <option value="">Any capacity</option>
          {[4, 8, 12, 16, 20].map(n =>
            <option key={n} value={n}>{n}+ seats</option>
          )}
        </select>
      </div>

      <State s={rooms} empty="No rooms match your filters. Try changing your search.">
        <div className="room-grid">
          {filteredRooms.map((r, index) => {
            const occupied = busy.includes(r.id);
            const amenities = (r.amenities || '')
              .split(',')
              .map(a => a.trim())
              .filter(Boolean);

           const isExpanded = expandedRoom === r.id;

return (
  <article
    className={`room-card ${occupied ? 'occupied-card' : 'available-card'}`}
    key={r.id}
  >
                <div className="room-cover">
  <img
    src={ROOM_IMAGES[index % ROOM_IMAGES.length]}
    alt={`${r.name} meeting room`}
    loading="lazy"
  />

  <div className="room-image-overlay"></div>

  <span className={`room-status ${occupied ? 'occupied' : 'available'}`}>
    <i /> {occupied ? 'Occupied' : 'Available now'}
  </span>

  <span className="room-capacity">{r.capacity} seats</span>
</div>

                <div className="room-card-body">
                  <div className="room-location">{r.location || 'Meeting space'}</div>
                  <h3>{r.name}</h3>

                  <div className="room-details">
                    <span>♙ {r.capacity} people</span>
                    <span>⌖ {r.location || 'Office'}</span>
                  </div>

                  <div className="room-amenities">
  {amenities.length ? amenities.map(a => (
    <span key={a}>{a}</span>
  )) : <span>Standard facilities</span>}
</div>

<button
  type="button"
  className="room-details-btn"
  aria-expanded={isExpanded}
  onClick={() =>
    setExpandedRoom(isExpanded ? null : r.id)
  }
>
  {isExpanded ? 'Hide room details −' : 'View room details +'}
</button>

{isExpanded && (
  <div className="room-expanded-details" id={`room-details-${r.id}`}>
    <h4>Room information</h4>

    <div className="room-info-row">
      <span>Room name</span>
      <strong>{r.name}</strong>
    </div>

    <div className="room-info-row">
      <span>Capacity</span>
      <strong>{r.capacity} people</strong>
    </div>

    <div className="room-info-row">
      <span>Location</span>
      <strong>{r.location || 'Not specified'}</strong>
    </div>

    <div className="room-info-row">
      <span>Current status</span>
      <strong className={occupied ? 'text-occupied' : 'text-available'}>
        {occupied ? 'Occupied' : 'Available'}
      </strong>
    </div>

    <div className="room-info-row">
      <span>Amenities</span>
      <strong>{amenities.length ? amenities.join(', ') : 'Standard facilities'}</strong>
    </div>
  </div>
)}

                  {slots[r.id] && (
                    <div className="room-slot">
                      {slots[r.id].error ? (
                        <p className="state bad">{slots[r.id].error}</p>
                      ) : (
                        <>
                          <b>Next free hour</b>
                          <p>
                            {dayLabel(slots[r.id].start)} · {time(slots[r.id].start)}
                            {' – '}{time(slots[r.id].end)}
                          </p>
                          <button
                            className="link"
                            onClick={() => onBook({
                              room_id: r.id,
                              date: slots[r.id].start.slice(0, 10),
                              start: slots[r.id].start.slice(11, 16),
                              end: slots[r.id].end.slice(11, 16)
                            })}
                          >
                            Book this slot →
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  <div className="room-card-actions">
                    <button className="btn ghost" onClick={() => findSlot(r.id)}>
                      Find free slot
                    </button>
                    <button className="btn" onClick={() => onBook({ room_id: r.id })}>
                      Book room →
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </State>
    </div>
  );
}


function Bookings({ tick, onEdit, onChanged }) {
  const [date, setDate] = useState('');
  const [room, setRoom] = useState('');
  const [who, setWho] = useState('');
  const rooms = useLoad(() => api.rooms(), []);
  const bk = useLoad(() => api.bookings({ date, room_id: room, employee: who }), [date, room, who, tick]);
  const [err, setErr] = useState('');
  const cancel = async b => {
    if (!window.confirm(`Cancel "${b.title}" in ${b.room_name}?`)) return;
    try { await api.remove(b.id); onChanged(); } catch (e) { setErr(e.message); }
  };
  return (
    <>
      <div className="bar">
        <label>My bookings<input placeholder="Type your name" value={who} onChange={e => setWho(e.target.value)} /></label>
        <label>Date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>Room<select value={room} onChange={e => setRoom(e.target.value)}>
          <option value="">All rooms</option>{rooms.data?.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></label>
        {(date || room || who) && <button className="btn ghost" onClick={() => { setDate(''); setRoom(''); setWho(''); }}>Clear filters</button>}
        <span className="hint">{date ? `Showing ${dayLabel(date)}` : 'Showing upcoming bookings'}</span>
      </div>
      {err && <p className="state bad">{err}</p>}
      <State s={bk} empty="No bookings match. Book a room to fill this list.">
        <div className="list">{bk.data?.map(b => (
          <div className="item" key={b.id}>
            <div><h3>{b.title}</h3><p>{b.room_name} · {b.employee_name} · {b.attendees} attendees</p></div>
            <div className="when"><b>{time(b.start_time)}–{time(b.end_time)}</b>{dayLabel(b.start_time)}</div>
            <div className="acts"><button className="btn ghost" onClick={() => onEdit(b)}>Edit</button>
              <button className="btn danger" onClick={() => cancel(b)}>Cancel</button></div>
          </div>
        ))}</div>
      </State>
    </>
  );
}


function BookingModal({ init, onClose, onSaved }) {
  const edit = !!init?.id;
  const rooms = useLoad(() => api.rooms(), []);

  const [f, setF] = useState(edit
    ? {
        room_id: init.room_id,
        employee_name: init.employee_name,
        employee_email: init.employee_email || '',
        title: init.title,
        attendees: init.attendees,
        date: init.start_time.slice(0, 10),
        start: init.start_time.slice(11, 16),
        end: init.end_time.slice(11, 16)
      }
    : {
        room_id: init?.room_id || '',
        employee_name: '',
        employee_email: '',
        title: '',
        attendees: 2,
        date: init?.date || today(),
        start: init?.start || '',
        end: init?.end || '',
        repeat_weeks: 0
      });

  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(edit ? init.employee_email || '' : '');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [mailMsg, setMailMsg] = useState('');

  const isOk = !!f.employee_email &&
    f.employee_email.toLowerCase() === verified.toLowerCase();

  const sendCode = async () => {
    setMailMsg('');
    try {
      await api.sendCode(f.employee_email);
      setCodeSent(true);
      setMailMsg('Verification code sent. Check your inbox. Valid for 10 minutes.');
    } catch (x) {
      setMailMsg(x.message);
    }
  };

  const verify = async () => {
    try {
      await api.verify(f.employee_email, code);
      setVerified(f.employee_email);
      setMailMsg('');
    } catch (x) {
      setMailMsg(x.message);
    }
  };

  const set = k => e => setF({ ...f, [k]: e.target.value });

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setErr(null);

    try {
      const res = await api.save({
        repeat_weeks: edit ? 0 : +f.repeat_weeks || 0,
        room_id: +f.room_id,
        employee_name: f.employee_name,
        employee_email: f.employee_email,
        title: f.title,
        attendees: +f.attendees,
        start_time: `${f.date}T${f.start}`,
        end_time: `${f.date}T${f.end}`
      }, edit ? init.id : null);

      onSaved(res);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="veil" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="modal booking-modal" onSubmit={submit}>

        <div className="booking-modal-header">
          <div>
            <span className="modal-kicker">MEETING ROOM MANAGEMENT</span>
            <h2>{edit ? 'Edit your booking' : 'Book a meeting room'}</h2>
            <p>Enter your meeting details below to reserve your space.</p>
          </div>
          <button type="button" className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="booking-section">
          <h3>Meeting information</h3>

          <label className="booking-field">
            Meeting title
            <input
              required
              maxLength={120}
              placeholder="e.g. Project discussion"
              value={f.title}
              onChange={set('title')}
            />
          </label>

          <label className="booking-field">
            Your name
            <input
              required
              maxLength={80}
              placeholder="Enter your full name"
              value={f.employee_name}
              onChange={set('employee_name')}
            />
          </label>
        </div>

        <div className="booking-section">
          <h3>Email verification</h3>

          <div className="mailbox booking-mailbox">
            <label className="booking-field">
              Email address
              <input
                type="email"
                required
                maxLength={120}
                placeholder="you@company.com"
                value={f.employee_email}
                onChange={e => {
                  set('employee_email')(e);
                  setCodeSent(false);
                  setCode('');
                  setMailMsg('');
                }}
              />
            </label>

            {isOk ? (
              <p className="okmail">
                <span>✓</span> Email successfully verified
              </p>
            ) : (
              <div className="verify booking-verify">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!/^\S+@\S+\.\S+$/.test(f.employee_email)}
                  onClick={sendCode}
                >
                  {codeSent ? 'Resend code' : 'Send verification code'}
                </button>

                {codeSent && (
                  <>
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="6-digit OTP"
                      value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                    />
                    <button
                      type="button"
                      className="btn"
                      disabled={code.length !== 6}
                      onClick={verify}
                    >
                      Verify
                    </button>
                  </>
                )}
              </div>
            )}

            {mailMsg && <p className="sub">{mailMsg}</p>}
          </div>
        </div>

        <div className="booking-section">
          <h3>Room and participants</h3>

          <div className="two booking-grid">
            <label className="booking-field">
              Select room
              <select required value={f.room_id} onChange={set('room_id')}>
                <option value="" disabled>Choose a meeting room</option>
                {rooms.data?.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.capacity} seats)
                  </option>
                ))}
              </select>
            </label>

            <label className="booking-field">
              Number of attendees
              <input
                type="number"
                min="1"
                required
                value={f.attendees}
                onChange={set('attendees')}
              />
            </label>
          </div>
        </div>

        <div className="booking-section">
          <h3>Date and schedule</h3>

          <div className="two booking-grid">
            <label className="booking-field">
              Meeting date
              <input
                type="date"
                required
                min={today()}
                value={f.date}
                onChange={set('date')}
              />
            </label>

            <div className="two booking-time-grid">
              <label className="booking-field">
                Start time
                <input
                  type="time"
                  required
                  value={f.start}
                  onChange={set('start')}
                />
              </label>

              <label className="booking-field">
                End time
                <input
                  type="time"
                  required
                  value={f.end}
                  onChange={set('end')}
                />
              </label>
            </div>
          </div>

          {!edit && (
            <label className="booking-field booking-repeat">
              Repeat booking
              <select value={f.repeat_weeks} onChange={set('repeat_weeks')}>
                <option value={0}>Does not repeat</option>
                {[4, 8, 12].map(n => (
                  <option key={n} value={n}>
                    Weekly, {n} more weeks
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {err && (
          <div className="state bad">
            {err.message}

            {err.alternatives?.length > 0 && (
              <div className="alts">
                <span>Available rooms at this time:</span>
                {err.alternatives.map(r => (
                  <button
                    type="button"
                    className="btn ghost"
                    key={r.id}
                    onClick={() => {
                      setF({ ...f, room_id: r.id });
                      setErr(null);
                    }}
                  >
                    {r.name} · {r.capacity} seats
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="acts booking-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>

          <button
            className="btn"
            disabled={busy || !isOk}
            title={isOk ? '' : 'Verify your email first'}
          >
            {busy ? 'Saving...' : edit ? 'Save changes' : 'Confirm booking'}
          </button>
        </div>

      </form>
    </div>
  );
}


 
function Calendar({ tick, onBook, onEdit }) {
  const rooms = useLoad(() => api.rooms(), []);
  const [room, setRoom] = useState('');
  const [off, setOff] = useState(0);

  const rid = room || rooms.data?.[0]?.id;

  const iso = d =>
    new Date(d - d.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 10);

  const mon = new Date();
  mon.setHours(0, 0, 0, 0);
  mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7) + off * 7);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mon);
    d.setDate(d.getDate() + i);
    return d;
  });

  const bk = useLoad(
    () => rid
      ? api.bookings({
          room_id: rid,
          date_from: iso(days[0]),
          date_to: iso(days[6])
        })
      : Promise.resolve([]),
    [rid, off, tick]
  );

  const H0 = 8;
  const H1 = 20;
  const HH = 52;
  const pad = n => String(n).padStart(2, '0');

  const pos = d => {
    const x = new Date(d);
    return (x.getHours() + x.getMinutes() / 60 - H0) * HH;
  };

  const now = new Date();
  const todayDate = iso(now);
  const currentTop = pos(now);
  const showNow = currentTop >= 0 && currentTop <= (H1 - H0) * HH;

  const click = (e, d) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const h = Math.min(H1 - 1, H0 + Math.floor(y / HH));

    onBook({
      room_id: rid,
      date: iso(d),
      start: `${pad(h)}:00`,
      end: `${pad(h + 1)}:00`
    });
  };

  const colors = ['blue', 'purple', 'teal', 'orange', 'pink'];

  return (
    <>
      <div className="calendar-toolbar">
        <label>
          Select meeting room
          <select value={rid || ''} onChange={e => setRoom(e.target.value)}>
            {rooms.data?.map(r => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.capacity} seats)
              </option>
            ))}
          </select>
        </label>

        <div className="calendar-navigation">
          <button className="btn ghost" onClick={() => setOff(off - 1)}>
            ← Previous
          </button>

          <button className="btn ghost" onClick={() => setOff(0)}>
            Today
          </button>

          <button className="btn ghost" onClick={() => setOff(off + 1)}>
            Next →
          </button>
        </div>
      </div>

      <div className="calendar-description">
        <div>
          <h2>Weekly schedule</h2>
          <p>Manage meetings and check room availability.</p>
        </div>
        <span>{days[0].toLocaleDateString()} – {days[6].toLocaleDateString()}</span>
      </div>

      {bk.loading && <p className="state">Loading calendar…</p>}
      {bk.error && <p className="state bad">{bk.error}</p>}

      {!bk.loading && !bk.error && (
        <div className="panel cal">
          <div className="cal-head">
            <div>Time</div>

            {days.map(d => {
              const isToday = iso(d) === todayDate;

              return (
                <div
                  key={+d}
                  className={isToday ? 'td today-heading' : ''}
                >
                  {d.toLocaleDateString([], { weekday: 'short' })}
                  <strong>{d.getDate()}</strong>
                  <small>
                    {d.toLocaleDateString([], { month: 'short' })}
                  </small>
                </div>
              );
            })}
          </div>

          <div className="cal-body">
            <div className="cal-hours">
              {Array.from({ length: H1 - H0 }, (_, i) => (
                <span key={i} style={{ height: HH }}>
                  {pad(H0 + i)}:00
                </span>
              ))}
            </div>

            {days.map(d => {
              const isToday = iso(d) === todayDate;

              return (
                <div
                  className={`cal-col ${isToday ? 'today-col' : ''}`}
                  key={+d}
                  style={{ height: (H1 - H0) * HH }}
                  onClick={e => click(e, d)}
                >
                  {Array.from({ length: H1 - H0 }, (_, i) => (
                    <div
                      className="cal-hour-line"
                      key={i}
                      style={{ top: i * HH }}
                    />
                  ))}

                  {isToday && showNow && (
                    <div
                      className="cal-current-time"
                      style={{ top: currentTop }}
                    >
                      <span />
                    </div>
                  )}

                  {bk.data?.filter(
                    b => iso(new Date(b.start_time)) === iso(d)
                  ).map((b, index) => (
                    <div
                      className={`cal-ev event-${colors[index % colors.length]}`}
                      key={b.id}
                      style={{
                        top: pos(b.start_time),
                        height: Math.max(
                          25,
                          pos(b.end_time) - pos(b.start_time)
                        )
                      }}
                      title={`${b.title} · ${b.employee_name}`}
                      onClick={e => {
                        e.stopPropagation();
                        onEdit(b);
                      }}
                    >
                      <b>{b.title}</b>
                      <span>{time(b.start_time)} – {time(b.end_time)}</span>
                      <small>{b.employee_name}</small>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

const TITLES = { dashboard: 'Dashboard', calendar: 'Calendar', rooms: 'Meeting rooms', bookings: 'Bookings' };

export default function App() {
  const [tab, setTab] = useState('dashboard');
  const [modal, setModal] = useState(null);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const refresh = () => setTick(t => t + 1);
  useEffect(() => { const i = setInterval(refresh, 60000); return () => clearInterval(i); }, []);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  return (
    <div className="shell">
      <aside>
        <div className="logo"><span>R</span>Room Board</div>
        <nav>{[['dashboard', 'dash'], ['calendar', 'cal'], ['rooms', 'rooms'], ['bookings', 'list']].map(([k, i]) =>
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon n={i} />{TITLES[k]}</button>)}</nav>
        <button className="theme" onClick={() => setDark(!dark)}><Icon n="moon" />{dark ? 'Light mode' : 'Dark mode'}</button>
      </aside>
      <div className="main">
        <div className="top">
          <div><h1>{TITLES[tab]}</h1><p>{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
          <button className="btn" onClick={() => setModal({})}><Icon n="plus" s={16} /> New booking</button>
        </div>
        <main>
          {notice && <div className="notice">{notice}<button onClick={() => setNotice('')}>Dismiss</button></div>}
          {tab === 'dashboard' && <Dashboard tick={tick} />}
          {tab === 'calendar' && <Calendar tick={tick} onBook={setModal} onEdit={setModal} />}
          {tab === 'rooms' && <Rooms tick={tick} onBook={setModal} />}
          {tab === 'bookings' && <Bookings tick={tick} onEdit={setModal} onChanged={refresh} />}
        </main>
      </div>
      {modal && <BookingModal init={modal} onClose={() => setModal(null)} onSaved={res => { setModal(null); refresh(); setNotice(res?.created > 1 || res?.skipped?.length ? `${res.created} booking(s) created.` + (res.skipped.length ? ` Skipped ${res.skipped.map(x => x.date).join(', ')} because of conflicts.` : '') : ''); }} />}
    </div>
  );
}


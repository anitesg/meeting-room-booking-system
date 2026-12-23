import asyncio
import datetime as dt
import logging
import os
import secrets
import smtplib
from contextlib import asynccontextmanager

from email.message import EmailMessage

from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

engine = create_engine(
    os.getenv("DATABASE_URL", "postgresql+psycopg://app:app@localhost:5432/rooms"),
    pool_pre_ping=True,
)


@asynccontextmanager
async def lifespan(_):
    sql = open(os.path.join(os.path.dirname(__file__), "schema.sql")).read()
    with engine.begin() as c:
        for stmt in filter(str.strip, sql.split(";")):
            c.execute(text(stmt))
    task = asyncio.create_task(reminder_loop())
    yield
    task.cancel()


app = FastAPI(title="Meeting Room Booking", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def q(c, sql, **p):
    return [dict(r) for r in c.execute(text(sql), p).mappings()]


EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class BookingIn(BaseModel):
    model_config = {"str_strip_whitespace": True}
    room_id: int
    employee_name: str = Field(min_length=1, max_length=80)
    employee_email: str = Field(max_length=120, pattern=EMAIL_RE)
    title: str = Field(min_length=1, max_length=120)
    attendees: int = Field(ge=1)
    start_time: dt.datetime
    end_time: dt.datetime
    repeat_weeks: int = Field(0, ge=0, le=26)


log = logging.getLogger("mail")


def send_mail(to, subject, body):
    """Send via SMTP; with no SMTP_HOST set, just log the email (dev mode). Never raises."""
    if not to:
        return
    host = os.getenv("SMTP_HOST")
    if not host:
        log.warning("EMAIL (SMTP not configured) to=%s subject=%s\n%s", to, subject, body)
        return
    try:
        m = EmailMessage()
        m["From"], m["To"], m["Subject"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "rooms@example.com", to, subject
        m.set_content(body)
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as srv:
            if os.getenv("SMTP_USER"):
                srv.starttls()
                srv.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD", ""))
            srv.send_message(m)
    except Exception:
        log.exception("Could not send email to %s", to)


def when(b):
    return f"{b['start_time']:%A %d %B %Y, %H:%M}-{b['end_time']:%H:%M}"


def room_name(rid):
    with engine.connect() as c:
        return q(c, "select name from rooms where id = :i", i=rid)[0]["name"]


def send_reminders():
    now = dt.datetime.now()
    with engine.begin() as c:
        due = q(c, """select b.*, r.name room_name from bookings b join rooms r on r.id = b.room_id
                      where b.employee_email <> '' and not b.reminder_sent and b.start_time > :n and b.start_time <= :l""",
                n=now, l=now + dt.timedelta(minutes=15))
        for b in due:
            c.execute(text("update bookings set reminder_sent = true where id = :i"), {"i": b["id"]})
    for b in due:
        send_mail(b["employee_email"], f"Reminder: {b['title']} starts soon",
                  f"Hi {b['employee_name']},\n\nYour meeting starts in less than 15 minutes.\nRoom: {b['room_name']}\nWhen: {when(b)}\n")


async def reminder_loop():
    while True:
        try:
            await asyncio.to_thread(send_reminders)
        except Exception:
            log.exception("Reminder run failed")
        await asyncio.sleep(60)


def require_verified(c, email):
    r = q(c, "select verified_until from email_verifications where email = :e", e=email.lower())
    if not r or not r[0]["verified_until"] or r[0]["verified_until"] < dt.datetime.now():
        raise HTTPException(403, "Verify your email address first. We send a 6-digit code to it.")


CLASH = "b.room_id = {r} and b.start_time < :e and b.end_time > :s and b.id <> :x"


def free_rooms(c, s, e, attendees, exclude=0):
    return q(c, f"""select r.* from rooms r where r.capacity >= :a and not exists
        (select 1 from bookings b where {CLASH.format(r='r.id')}) order by r.capacity, r.name""",
             a=attendees, s=s, e=e, x=exclude)

def validate(
c, b: BookingIn, exclude=0):
    room = (q(c, "select * from rooms where id = :i", i=b.room_id) or [None])[0]
    if not room:
        raise HTTPException(404, "Meeting room not found.")
    if b.end_time <= b.start_time:
        raise HTTPException(422, "End time must be later than start time.")
    if b.start_time.date() != b.end_time.date():
        raise HTTPException(422, "A booking must start and end on the same day.")
    if b.start_time.time() < dt.time(8) or b.end_time.time() > dt.time(20):
        raise HTTPException(422, "Bookings are only allowed between 08:00 and 20:00.")
    if b.end_time - b.start_time > dt.timedelta(hours=4):
        raise HTTPException(422, "A booking can last at most 4 hours.")
    if b.start_time < dt.datetime.now():
        raise HTTPException(422, "Bookings cannot be made for a past date or time.")
    if b.attendees > room["capacity"]:
        raise HTTPException(422, f"{room['name']} seats {room['capacity']}, but {b.attendees} attendees were entered.")
    clash = q(c, f"select b.* from bookings b where {CLASH.format(r=':r')} limit 1",
              r=b.room_id, s=b.start_time, e=b.end_time, x=exclude)
    if clash:
        k = clash[0]
        raise HTTPException(409, {
            "message": f"{room['name']} is already booked {k['start_time']:%H:%M}-{k['end_time']:%H:%M} ({k['title']}).",
            "alternatives": free_rooms(c, b.start_time, b.end_time, b.attendees, exclude)})
    
def validate_waitlist(c, b: BookingIn):
    room = (q(c, "select * from rooms where id = :i", i=b.room_id) or [None])[0]

    if not room:
        raise HTTPException(404, "Meeting room not found.")

    if b.end_time <= b.start_time:
        raise HTTPException(422, "End time must be later than start time.")

    if b.start_time.date() != b.end_time.date():
        raise HTTPException(422, "A booking must start and end on the same day.")

    if b.start_time.time() < dt.time(8) or b.end_time.time() > dt.time(20):
        raise HTTPException(422, "Bookings are only allowed between 08:00 and 20:00.")

    if b.end_time - b.start_time > dt.timedelta(hours=4):
        raise HTTPException(422, "A booking can last at most 4 hours.")

    if b.start_time < dt.datetime.now():
        raise HTTPException(422, "Waitlist requests cannot be for past dates or times.")

    if b.attendees > room["capacity"]:
        raise HTTPException(422, f"{room['name']} seats {room['capacity']}, but {b.attendees} attendees were entered.")



class EmailIn(BaseModel):
    model_config = {"str_strip_whitespace": True}
    email: str = Field(max_length=120, pattern=EMAIL_RE)


class CodeIn(EmailIn):
    code: str = Field(min_length=6, max_length=6)


@app.post("/api/email/send-code")
def send_code(e: EmailIn, bg: BackgroundTasks):
    email, now = e.email.lower(), dt.datetime.now()
    with engine.begin() as c:
        old = q(c, "select sent_at from email_verifications where email = :e", e=email)
        if old and old[0]["sent_at"] and (now - old[0]["sent_at"]).total_seconds() < 30:
            raise HTTPException(429, "Please wait 30 seconds before asking for another code.")
        code = f"{secrets.randbelow(10 ** 6):06d}"
        c.execute(text("""insert into email_verifications (email, code, expires_at, sent_at, attempts) values (:e, :c, :x, :n, 0)
            on conflict (email) do update set code = :c, expires_at = :x, sent_at = :n, attempts = 0"""),
                  {"e": email, "c": code, "x": now + dt.timedelta(minutes=10), "n": now})
    bg.add_task(send_mail, email, "Your Room Board verification code",
                f"Your Room Board verification code is {code}. It expires in 10 minutes.\nIf you did not ask for it, ignore this email.\n")
    return {"sent": True}


@app.post("/api/email/verify")
def verify_code(v: CodeIn):
    email, now = v.email.lower(), dt.datetime.now()
    with engine.begin() as c:
        r = q(c, "select * from email_verifications where email = :e", e=email)
        ok = bool(r) and r[0]["expires_at"] is not None and r[0]["expires_at"] >= now \
            and r[0]["attempts"] < 5 and secrets.compare_digest(r[0]["code"] or "", v.code)
        if ok:
            c.execute(text("update email_verifications set verified_until = :u, expires_at = null, code = null where email = :e"),
                      {"u": now + dt.timedelta(minutes=30), "e": email})
        elif r:
            c.execute(text("update email_verifications set attempts = attempts + 1 where email = :e"), {"e": email})
    if not ok:
        raise HTTPException(400, "Wrong or expired code. Request a new one if needed.")
    return {"verified": True}


@app.get("/api/rooms")
def rooms(min_capacity: int = 0, amenity: str = ""):
    with engine.connect() as c:
        return q(c, "select * from rooms where capacity >= :m and amenities ilike :a order by capacity, name",
                 m=min_capacity, a=f"%{amenity.strip()}%")


@app.get("/api/rooms/{rid}/next-slot")
def next_slot(rid: int, minutes: int = 60):
    need = dt.timedelta(minutes=min(max(minutes, 15), 240))
    now = dt.datetime.now().replace(second=0, microsecond=0)
    t = now + dt.timedelta(minutes=(15 - now.minute % 15) % 15)
    with engine.connect() as c:
        if not q(c, "select id from rooms where id = :i", i=rid):
            raise HTTPException(404, "Meeting room not found.")
        busy = q(c, "select start_time, end_time from bookings where room_id = :r and end_time > :n order by start_time", r=rid, n=t)
    for _ in range(14 * 96):
        if t.time() < dt.time(8):
            t = t.replace(hour=8, minute=0)
        e = t + need
        if e.date() != t.date() or e.time() > dt.time(20):
            t = (t + dt.timedelta(days=1)).replace(hour=8, minute=0)
            continue
        clash = next((x for x in busy if x["start_time"] < e and x["end_time"] > t), None)
        if not clash:
            return {"start": t, "end": e}
        t = max(clash["end_time"], t + dt.timedelta(minutes=15))
    raise HTTPException(404, "No free slot in the next 14 days.")


@app.get("/api/analytics")
def analytics():
    with engine.connect() as c:
        return {
            "by_room": q(c, "select r.name, count(b.id) n from rooms r left join bookings b on b.room_id = r.id group by r.name order by n desc, r.name"),
            "by_hour": q(c, "select cast(extract(hour from start_time) as int) h, count(*) n from bookings group by 1 order by 1"),
        }


@app.get("/api/bookings")
def bookings(date: dt.date | None = None, room_id: int | None = None,
             date_from: dt.date | None = None, date_to: dt.date | None = None, employee: str = ""):
    conds, p = [], {}
    if date:
        conds.append("cast(b.start_time as date) = :d"); p["d"] = date
    elif date_from or date_to:
        if date_from:
            conds.append("cast(b.start_time as date) >= :f"); p["f"] = date_from
        if date_to:
            conds.append("cast(b.start_time as date) <= :t"); p["t"] = date_to
    else:
        conds.append("b.end_time > :now"); p["now"] = dt.datetime.now()
    if room_id:
        conds.append("b.room_id = :r"); p["r"] = room_id
    if employee.strip():
        conds.append("lower(b.employee_name) like :emp"); p["emp"] = f"%{employee.strip().lower()}%"
    with engine.connect() as c:
        return q(c, f"""select b.*, r.name room_name, r.capacity room_capacity, r.location from bookings b
            join rooms r on r.id = b.room_id where {' and '.join(conds)} order by b.start_time""", **p)


COLS = "room_id, employee_name, employee_email, title, attendees, start_time, end_time"
VALS = ":room_id, :employee_name, :employee_email, :title, :attendees, :start_time, :end_time"
RACE = {"message": "That slot was just taken by someone else. Pick another time.", "alternatives": []}


def insert_one(b: BookingIn):
    with engine.begin() as c:
        require_verified(c, b.employee_email)
        validate(c, b)
        return q(c, f"insert into bookings ({COLS}) values ({VALS}) returning *",
                 **b.model_dump(exclude={"repeat_weeks"}))[0]


@app.post("/api/bookings", status_code=201)
def create(b: BookingIn, bg: BackgroundTasks):
    try:
        first = insert_one(b)
    except IntegrityError:
        raise HTTPException(409, RACE)
    made, skipped = 1, []
    for i in range(1, b.repeat_weeks + 1):
        w = dt.timedelta(weeks=i)
        n = b.model_copy(update={"start_time": b.start_time + w, "end_time": b.end_time + w})
        try:
            insert_one(n); made += 1
        except HTTPException as e:
            why = e.detail["message"] if isinstance(e.detail, dict) else e.detail
            skipped.append({"date": f"{n.start_time:%Y-%m-%d}", "reason": why})
        except IntegrityError:
            skipped.append({"date": f"{n.start_time:%Y-%m-%d}", "reason": "Slot was just taken."})
    if b.employee_email:
        extra = ""
        if b.repeat_weeks:
            extra = f"\nWeekly series: {made} booked" + (f", skipped (conflicts): {', '.join(x['date'] for x in skipped)}" if skipped else "")
        bg.add_task(send_mail, b.employee_email, f"Booking confirmed: {b.title}",
                    f"Hi {b.employee_name},\n\nYour booking is confirmed.\nRoom: {room_name(b.room_id)}\nWhen: {when(first)}\nAttendees: {b.attendees}{extra}\n")
    return {**first, "created": made, "skipped": skipped}

@app.post("/api/waitlist", status_code=201)
def join_waitlist(b: BookingIn):
    with engine.begin() as c:
        require_verified(c, b.employee_email)
        validate_waitlist(c, b)

        existing = q(
            c,
            """
            SELECT id FROM booking_waitlist
            WHERE room_id = :room_id
              AND employee_email = :email
              AND start_time = :start
              AND end_time = :end
              AND status IN ('waiting', 'notified')
            LIMIT 1
            """,
            room_id=b.room_id,
            email=b.employee_email.lower(),
            start=b.start_time,
            end=b.end_time
        )

        if existing:
            raise HTTPException(409, "You have already joined this waitlist.")

        c.execute(
    text("""
        INSERT INTO booking_waitlist
        (room_id, employee_name, employee_email, title,
         attendees, start_time, end_time)
        VALUES
        (:room_id, :name, :email, :title, :attendees, :start, :end)
    """),
    {
        "room_id": b.room_id,
        "name": b.employee_name,
        "email": b.employee_email.lower(),
        "title": b.title,
        "attendees": b.attendees,
        "start": b.start_time,
        "end": b.end_time
    }
)
            

    return {"message": "You have successfully joined the waitlist."}



@app.put("/api/bookings/{bid}")
def update(bid: int, b: BookingIn, bg: BackgroundTasks):
    try:
        with engine.begin() as c:
            cur = q(c, "select employee_email from bookings where id = :i", i=bid)
            if not cur:
                raise HTTPException(404, "Booking not found.")
            if b.employee_email.lower() != cur[0]["employee_email"].lower():
                require_verified(c, b.employee_email)
            validate(c, b, exclude=bid)
            row = q(c, "update bookings set room_id=:room_id, employee_name=:employee_name, employee_email=:employee_email, "
                       "title=:title, attendees=:attendees, start_time=:start_time, end_time=:end_time, reminder_sent=false "
                       "where id=:i returning *", i=bid, **b.model_dump(exclude={"repeat_weeks"}))[0]
    except IntegrityError:
        raise HTTPException(409, RACE)
    if row["employee_email"]:
        bg.add_task(send_mail, row["employee_email"], f"Booking updated: {row['title']}",
                    f"Hi {row['employee_name']},\n\nYour booking was updated.\nRoom: {room_name(row['room_id'])}\nWhen: {when(row)}\n")
    return row


@app.delete("/api/bookings/{bid}", status_code=204)
def cancel(bid: int, bg: BackgroundTasks):
    with engine.begin() as c:
        old = q(c, "select b.*, r.name room_name from bookings b join rooms r on r.id = b.room_id where b.id = :i", i=bid)
        if not old:
            raise HTTPException(404, "Booking not found.")
        c.execute(text("delete from bookings where id = :i"), {"i": bid})
    o = old[0]
    if o["employee_email"]:
        bg.add_task(send_mail, o["employee_email"], f"Booking cancelled: {o['title']}",
                    f"Hi {o['employee_name']},\n\nYour booking was cancelled.\nRoom: {o['room_name']}\nWas: {when(o)}\n")


@app.get("/api/dashboard")
def dashboard():
    now = dt.datetime.now()
    day = dt.datetime.combine(now.date(), dt.time.min)
    with engine.connect() as c:
        total = q(c, "select count(*) n from rooms")[0]["n"]
        today = q(c, "select count(*) n from bookings where start_time >= :a and start_time < :b",
                  a=day, b=day + dt.timedelta(days=1))[0]["n"]
        busy = [r["room_id"] for r in q(c, "select distinct room_id from bookings where start_time <= :n and end_time > :n", n=now)]
    return {"total_rooms": total, "bookings_today": today, "occupied": len(busy),
            "available": total - len(busy), "occupied_room_ids": busy}

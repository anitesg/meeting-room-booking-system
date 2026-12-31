import asyncio
import datetime as dt
import hashlib
import hmac
import logging
import os
import secrets
import smtplib
from contextlib import asynccontextmanager

from email.message import EmailMessage

import jwt
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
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
    seed_users()
    task = asyncio.create_task(reminder_loop())
    yield
    task.cancel()


app = FastAPI(title="Meeting Room Booking", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
PUBLIC = ("/api/auth/register", "/api/auth/login", "/api/email/")


@app.middleware("http")
async def require_login(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and not path.startswith(PUBLIC) and request.method != "OPTIONS":
        user = user_from(request.headers.get("authorization", ""))
        if not user:
            return JSONResponse({"detail": "Please log in."}, status_code=401)
        request.state.user = user
    return await call_next(request)


def q(c, sql, **p):
    return [dict(r) for r in c.execute(text(sql), p).mappings()]


EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class BookingIn(BaseModel):
    model_config = {"str_strip_whitespace": True}
    room_id: int
    employee_name: str = Field("", max_length=80)
    employee_email: str = Field("", max_length=120)
    title: str = Field(min_length=1, max_length=120)
    attendees: int = Field(ge=1)
    start_time: dt.datetime
    end_time: dt.datetime
    repeat_weeks: int = Field(0, ge=0, le=26)
    agenda: str = Field("", max_length=1000)
    equipment: list[str] = []
    invitees: list[int] = []


log = logging.getLogger("mail")


def send_mail(to, subject, body):
    """Send via SMTP; with no SMTP_HOST set, just log the email (dev mode). Never raises."""
    if not to:
        return True
    host = os.getenv("SMTP_HOST")
    if not host:
        log.warning("EMAIL (SMTP not configured) to=%s subject=%s\n%s", to, subject, body)
        return True
    try:
        m = EmailMessage()
        m["From"], m["To"], m["Subject"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "rooms@example.com", to, subject
        m.set_content(body)
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as srv:
            if os.getenv("SMTP_USER"):
                srv.starttls()
                srv.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD", ""))
            srv.send_message(m)
        return True
    except Exception:
        log.exception("Could not send email to %s", to)
        return False


def when(b):
    return f"{b['start_time']:%A %d %B %Y, %H:%M}-{b['end_time']:%H:%M}"


def room_name(rid):
    with engine.connect() as c:
        return q(c, "select name from rooms where id = :i", i=rid)[0]["name"]


def send_reminders():
    now = dt.datetime.now()
    with engine.begin() as c:
        due = q(c, """select b.*, r.name room_name from bookings b join rooms r on r.id = b.room_id
                      where b.employee_email <> '' and b.status = 'confirmed' and not b.reminder_sent and b.start_time > :n and b.start_time <= :l""",
                n=now, l=now + dt.timedelta(minutes=15))
        for b in due:
            c.execute(text("update bookings set reminder_sent = true where id = :i"), {"i": b["id"]})
            push(c, b["user_id"], f"Reminder: '{b['title']}' starts in under 15 minutes in {b['room_name']}.")
    for b in due:
        send_mail(b["employee_email"], f"Reminder: {b['title']} starts soon",
                  f"Hi {b['employee_name']},\n\nYour meeting starts in less than 15 minutes.\nRoom: {b['room_name']}\nWhen: {when(b)}\n")


RELEASE_MIN = int(os.getenv("CHECKIN_GRACE_MINUTES", "10"))


def release_unclaimed():
    """Free rooms nobody checked in to. It is ONE atomic DELETE ... RETURNING, so a check-in and the
    release can never both win, and two app instances can never release the same booking twice."""
    now = dt.datetime.now()
    with engine.begin() as c:
        gone = q(c, """delete from bookings b using rooms r
                       where r.id = b.room_id and not b.checked_in and b.status = 'confirmed'
                         and b.start_time <= :cut and b.end_time > :n
                       returning b.*, r.name as room_name""",
                 cut=now - dt.timedelta(minutes=RELEASE_MIN), n=now)
        for b in gone:
            audit(c, "system", "booking.release", f"No check-in within {RELEASE_MIN} min: {b['title']} · {b['room_name']} · {b['start_time']:%d %b %H:%M}")
            push(c, b["user_id"], f"Room released: nobody checked in for '{b['title']}' in {b['room_name']}.")
            fill_waitlist(c, b["room_id"])
    for b in gone:
        send_mail(b["employee_email"], f"Room released: {b['title']}",
                  f"Hi {b['employee_name']},\n\nNobody checked in within {RELEASE_MIN} minutes, so {b['room_name']} was released.\nWas: {when(b)}\n")


async def reminder_loop():
    while True:
        try:
            await asyncio.to_thread(send_reminders)
            await asyncio.to_thread(release_unclaimed)
        except Exception:
            log.exception("Reminder run failed")
        await asyncio.sleep(30)


def require_verified(c, email):
    r = q(c, "select verified_until from email_verifications where email = :e", e=email.lower())
    if not r or not r[0]["verified_until"] or r[0]["verified_until"] < dt.datetime.now():
        raise HTTPException(403, "Verify your email address first. We send a 6-digit code to it.")


SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")


def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return f"{salt}${hashlib.pbkdf2_hmac('sha256', pw.encode(), salt.encode(), 200_000).hex()}"


def check_pw(pw, stored):
    return hmac.compare_digest(hash_pw(pw, stored.split("$")[0]), stored)


def make_token(uid):
    return jwt.encode({"sub": str(uid), "exp": dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=12)}, SECRET, algorithm="HS256")


def user_from(header):
    try:
        uid = int(jwt.decode(header.removeprefix("Bearer "), SECRET, algorithms=["HS256"])["sub"])
    except Exception:
        return None
    with engine.connect() as c:
        rows = q(c, "select id, name, email, role from users where id = :i", i=uid)
    return rows[0] if rows else None


def seed_users():
    with engine.begin() as c:
        if q(c, "select 1 from users limit 1"):
            return
        for n, e, pw, role in [("Admin", "admin@roomboard.com", "admin123", "admin"),
                               ("Demo Employee", "employee@roomboard.com", "employee123", "employee")]:
            c.execute(text("insert into users (name, email, password_hash, role) values (:n, :e, :p, :r)"),
                      {"n": n, "e": e, "p": hash_pw(pw), "r": role})


def audit(c, actor, action, detail):
    c.execute(text("insert into audit_log (actor, action, detail) values (:a, :b, :d)"), {"a": actor, "b": action, "d": detail[:300]})


def admin(request):
    if request.state.user["role"] != "admin":
        raise HTTPException(403, "Only admins can do this.")
    return request.state.user


def own(u, b):
    if u["role"] != "admin" and b["user_id"] != u["id"]:
        raise HTTPException(403, "You can only change your own bookings.")


def push(c, uid, msg):
    if uid:
        c.execute(text("insert into notifications (user_id, message) values (:u, :m)"), {"u": uid, "m": msg[:300]})


def fill_waitlist(c, room_id):
    """After a slot frees up, tell everyone waiting for a slot that is now completely free."""
    for w in q(c, "select w.*, r.name room_name from waitlist w join rooms r on r.id = w.room_id "
                  "where w.room_id = :r and not w.notified and w.start_time > :n", r=room_id, n=dt.datetime.now()):
        if not q(c, "select 1 from bookings b where b.room_id = :r and b.start_time < :e and b.end_time > :s limit 1",
                 r=room_id, s=w["start_time"], e=w["end_time"]):
            c.execute(text("update waitlist set notified = true where id = :i"), {"i": w["id"]})
            push(c, w["user_id"], f"{w['room_name']} is now free {w['start_time']:%a %d %b %H:%M}-{w['end_time']:%H:%M}. Book it before someone else does!")


def set_invites(c, bid, ids, owner):
    c.execute(text("delete from booking_invites where booking_id = :b"), {"b": bid})
    if ids:
        c.execute(text("insert into booking_invites (booking_id, user_id) select :b, id from users where id = any(:ids) and id <> :o"),
                  {"b": bid, "ids": list(set(ids)), "o": owner})


CLASH = "b.room_id = {r} and b.start_time < :e and b.end_time > :s and b.id <> :x"


def free_rooms(c, s, e, attendees, exclude=0):
    return q(c, f"""select r.* from rooms r where r.capacity >= :a and not r.unavailable and not exists
        (select 1 from bookings b where {CLASH.format(r='r.id')}) order by r.capacity, r.name""",
             a=attendees, s=s, e=e, x=exclude)


def validate(c, b: BookingIn, exclude=0):
    room = (q(c, "select * from rooms where id = :i", i=b.room_id) or [None])[0]
    if not room:
        raise HTTPException(404, "Meeting room not found.")
    if room["unavailable"]:
        raise HTTPException(422, f"{room['name']} is currently unavailable.")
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


class EmailIn(BaseModel):
    model_config = {"str_strip_whitespace": True}
    email: str = Field(max_length=120, pattern=EMAIL_RE)


class CodeIn(EmailIn):
    code: str = Field(min_length=6, max_length=6)


@app.post("/api/email/send-code")
def send_code(e: EmailIn):
    email, now = e.email.lower(), dt.datetime.now()
    with engine.begin() as c:
        old = q(c, "select sent_at from email_verifications where email = :e", e=email)
        if old and old[0]["sent_at"] and (now - old[0]["sent_at"]).total_seconds() < 30:
            raise HTTPException(429, "Please wait 30 seconds before asking for another code.")
        code = f"{secrets.randbelow(10 ** 6):06d}"
        c.execute(text("""insert into email_verifications (email, code, expires_at, sent_at, attempts) values (:e, :c, :x, :n, 0)
            on conflict (email) do update set code = :c, expires_at = :x, sent_at = :n, attempts = 0"""),
                  {"e": email, "c": code, "x": now + dt.timedelta(minutes=10), "n": now})
    ok = send_mail(email, "Your Room Board verification code",
                   f"Your Room Board verification code is {code}. It expires in 10 minutes.\nIf you did not ask for it, ignore this email.\n")
    if ok is False:
        with engine.begin() as c:
            c.execute(text("update email_verifications set sent_at = null where email = :e"), {"e": email})
        raise HTTPException(502, "Could not send the email. Check the SMTP settings in your .env file (run: docker compose logs backend).")
    return {"sent": True, "real": os.getenv("SMTP_HOST", "mailpit") not in ("", "mailpit")}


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


class RegisterIn(EmailIn):
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=8, max_length=100)


class LoginIn(BaseModel):
    email: str
    password: str


class PwIn(BaseModel):
    current: str
    new: str = Field(min_length=8, max_length=100)


class RoleIn(BaseModel):
    role: str = Field(pattern="^(admin|employee)$")


@app.post("/api/auth/register", status_code=201)
def register(r: RegisterIn):
    email = r.email.lower()
    try:
        with engine.begin() as c:
            require_verified(c, email)
            user = q(c, "insert into users (name, email, password_hash, role) values (:n, :e, :p, "
                        "case when (select count(*) from users) = 0 then 'admin' else 'employee' end) "
                        "returning id, name, email, role", n=r.name, e=email, p=hash_pw(r.password))[0]
            audit(c, email, "user.register", f"New account: {r.name}")
    except IntegrityError:
        raise HTTPException(409, "An account with this email already exists.")
    return {"token": make_token(user["id"]), "user": user}


@app.post("/api/auth/login")
def login(l: LoginIn):
    with engine.connect() as c:
        rows = q(c, "select * from users where email = :e", e=l.email.strip().lower())
    if not rows or not check_pw(l.password, rows[0]["password_hash"]):
        raise HTTPException(401, "Wrong email or password.")
    user = {k: rows[0][k] for k in ("id", "name", "email", "role")}
    return {"token": make_token(user["id"]), "user": user}


@app.post("/api/auth/password")
def change_password(p: PwIn, request: Request):
    u = request.state.user
    with engine.begin() as c:
        row = q(c, "select password_hash from users where id = :i", i=u["id"])[0]
        if not check_pw(p.current, row["password_hash"]):
            raise HTTPException(400, "Current password is wrong.")
        c.execute(text("update users set password_hash = :h where id = :i"), {"h": hash_pw(p.new), "i": u["id"]})
        audit(c, u["email"], "user.password", "Password changed")
    return {"ok": True}


@app.get("/api/users")
def users(request: Request):
    admin(request)
    with engine.connect() as c:
        return q(c, "select id, name, email, role, created_at from users order by id")


@app.put("/api/users/{uid}/role")
def set_role(uid: int, r: RoleIn, request: Request):
    me = admin(request)
    if uid == me["id"]:
        raise HTTPException(400, "You cannot change your own role.")
    with engine.begin() as c:
        row = q(c, "update users set role = :r where id = :i returning id, name, email, role", r=r.role, i=uid)
        if not row:
            raise HTTPException(404, "User not found.")
        audit(c, me["email"], "user.role", f"{row[0]['email']} is now {r.role}")
        return row[0]


@app.get("/api/activity")
def activity(request: Request):
    admin(request)
    with engine.connect() as c:
        return q(c, "select * from audit_log order by id desc limit 100")


@app.get("/api/bookings/{bid}/calendar.ics")
def calendar_file(bid: int):
    with engine.connect() as c:
        rows = q(c, "select b.*, r.name room_name, r.location from bookings b join rooms r on r.id = b.room_id where b.id = :i", i=bid)
    if not rows:
        raise HTTPException(404, "Booking not found.")
    b = rows[0]
    f = lambda d: d.strftime("%Y%m%dT%H%M%S")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Room Board//EN", "BEGIN:VEVENT", f"UID:booking-{bid}@roomboard",
             f"DTSTAMP:{f(dt.datetime.now())}", f"DTSTART:{f(b['start_time'])}", f"DTEND:{f(b['end_time'])}",
             f"SUMMARY:{b['title']}", f"LOCATION:{b['room_name']} - {b['location']}", "END:VEVENT", "END:VCALENDAR", ""]
    return Response("\r\n".join(lines), media_type="text/calendar",
                    headers={"Content-Disposition": f'attachment; filename="booking-{bid}.ics"'})


@app.get("/api/rooms")
def rooms(min_capacity: int = 0, amenity: str = "", search: str = "", request: Request = None):
    with engine.connect() as c:
        return q(c, """select r.*, exists(select 1 from favorites f where f.room_id = r.id and f.user_id = :u) as is_favorite
                       from rooms r where r.capacity >= :m and r.amenities ilike :a and (r.name ilike :s or r.location ilike :s)
                       order by is_favorite desc, r.capacity, r.name""",
                 u=request.state.user["id"], m=min_capacity, a=f"%{amenity.strip()}%", s=f"%{search.strip()}%")


class RoomIn(BaseModel):
    model_config = {"str_strip_whitespace": True}
    name: str = Field(min_length=1, max_length=80)
    capacity: int = Field(ge=1, le=500)
    location: str = Field(min_length=1, max_length=120)
    amenities: str = Field("", max_length=200)
    image_url: str = Field("", max_length=300)
    needs_approval: bool = False
    unavailable: bool = False


@app.post("/api/rooms", status_code=201)
def add_room(r: RoomIn, request: Request):
    admin(request)
    try:
        with engine.begin() as c:
            return q(c, "insert into rooms (name, capacity, location, amenities, image_url, needs_approval, unavailable) "
                        "values (:name, :capacity, :location, :amenities, :image_url, :needs_approval, :unavailable) returning *", **r.model_dump())[0]
    except IntegrityError:
        raise HTTPException(409, "A room with that name already exists.")


@app.put("/api/rooms/{rid}")
def edit_room(rid: int, r: RoomIn, request: Request):
    admin(request)
    try:
        with engine.begin() as c:
            row = q(c, "update rooms set name=:name, capacity=:capacity, location=:location, amenities=:amenities, "
                       "image_url=:image_url, needs_approval=:needs_approval, unavailable=:unavailable where id=:i returning *", i=rid, **r.model_dump())
            if not row:
                raise HTTPException(404, "Meeting room not found.")
            if q(c, "select 1 from bookings where room_id = :i and end_time > :n and attendees > :cap limit 1",
                 i=rid, n=dt.datetime.now(), cap=r.capacity):
                raise HTTPException(409, "Upcoming bookings have more attendees than the new capacity.")
            return row[0]
    except IntegrityError:
        raise HTTPException(409, "A room with that name already exists.")


@app.delete("/api/rooms/{rid}", status_code=204)
def delete_room(rid: int, request: Request):
    admin(request)
    with engine.begin() as c:
        if q(c, "select 1 from bookings where room_id = :i and end_time > :n limit 1", i=rid, n=dt.datetime.now()):
            raise HTTPException(409, "This room has upcoming bookings. Cancel them first.")
        if not c.execute(text("delete from rooms where id = :i"), {"i": rid}).rowcount:
            raise HTTPException(404, "Meeting room not found.")


@app.post("/api/bookings/{bid}/check-in")
def check_in(bid: int, request: Request):
    now = dt.datetime.now()
    with engine.begin() as c:
        rows = q(c, "select * from bookings where id = :i", i=bid)
        if not rows:
            raise HTTPException(404, "Booking not found.")
        b = rows[0]
        own(request.state.user, b)
        if b["status"] != "confirmed":
            raise HTTPException(422, "This booking is waiting for admin approval.")
        if b["checked_in"]:
            return b
        if not (b["start_time"] - dt.timedelta(minutes=10) <= now <= b["start_time"] + dt.timedelta(minutes=RELEASE_MIN)):
            raise HTTPException(422, f"Check-in opens 10 minutes before the meeting and closes {RELEASE_MIN} minutes after it starts.")
        return q(c, "update bookings set checked_in = true where id = :i returning *", i=bid)[0]


@app.post("/api/rooms/{rid}/favorite")
def toggle_favorite(rid: int, request: Request):
    uid = request.state.user["id"]
    try:
        with engine.begin() as c:
            if c.execute(text("delete from favorites where user_id = :u and room_id = :r"), {"u": uid, "r": rid}).rowcount:
                return {"is_favorite": False}
            c.execute(text("insert into favorites (user_id, room_id) values (:u, :r)"), {"u": uid, "r": rid})
            return {"is_favorite": True}
    except IntegrityError:
        raise HTTPException(404, "Meeting room not found.")


class WaitIn(BaseModel):
    room_id: int
    start_time: dt.datetime
    end_time: dt.datetime


@app.post("/api/waitlist", status_code=201)
def join_waitlist(w: WaitIn, request: Request):
    u = request.state.user
    if w.end_time <= w.start_time or w.start_time < dt.datetime.now():
        raise HTTPException(422, "Pick a valid future time range.")
    try:
        with engine.begin() as c:
            old = q(c, "select * from waitlist where user_id = :u and room_id = :r and start_time = :s and end_time = :e",
                    u=u["id"], r=w.room_id, s=w.start_time, e=w.end_time)
            if old:
                return old[0]
            return q(c, "insert into waitlist (user_id, room_id, start_time, end_time) values (:u, :r, :s, :e) returning *",
                     u=u["id"], r=w.room_id, s=w.start_time, e=w.end_time)[0]
    except IntegrityError:
        raise HTTPException(404, "Meeting room not found.")


@app.get("/api/waitlist")
def my_waitlist(request: Request):
    with engine.connect() as c:
        return q(c, "select w.*, r.name room_name from waitlist w join rooms r on r.id = w.room_id "
                    "where w.user_id = :u and w.end_time > :n order by w.start_time", u=request.state.user["id"], n=dt.datetime.now())


@app.delete("/api/waitlist/{wid}", status_code=204)
def leave_waitlist(wid: int, request: Request):
    with engine.begin() as c:
        if not c.execute(text("delete from waitlist where id = :i and user_id = :u"), {"i": wid, "u": request.state.user["id"]}).rowcount:
            raise HTTPException(404, "Waitlist entry not found.")


@app.get("/api/notifications")
def notifications(request: Request):
    with engine.connect() as c:
        items = q(c, "select * from notifications where user_id = :u order by id desc limit 30", u=request.state.user["id"])
    return {"items": items, "unread": sum(1 for i in items if not i["is_read"])}


@app.post("/api/notifications/read-all")
def read_all(request: Request):
    with engine.begin() as c:
        c.execute(text("update notifications set is_read = true where user_id = :u"), {"u": request.state.user["id"]})
    return {"ok": True}


class DecisionIn(BaseModel):
    approve: bool


@app.get("/api/people")
def people():
    with engine.connect() as c:
        return q(c, "select id, name from users order by name")


@app.post("/api/bookings/{bid}/decision")
def decide(bid: int, d: DecisionIn, bg: BackgroundTasks, request: Request):
    a = admin(request)
    with engine.begin() as c:
        rows = q(c, "select b.*, r.name room_name from bookings b join rooms r on r.id = b.room_id where b.id = :i", i=bid)
        if not rows:
            raise HTTPException(404, "Booking not found.")
        b = rows[0]
        if b["status"] != "pending":
            raise HTTPException(409, "This booking is not waiting for approval.")
        slot = f"{b['title']} · {b['room_name']} · {b['start_time']:%a %d %b %H:%M}"
        if d.approve:
            c.execute(text("update bookings set status = 'confirmed' where id = :i"), {"i": bid})
            audit(c, a["email"], "booking.approve", slot)
            push(c, b["user_id"], f"Approved: {slot}")
        else:
            c.execute(text("delete from bookings where id = :i"), {"i": bid})
            audit(c, a["email"], "booking.reject", slot)
            push(c, b["user_id"], f"Rejected: {slot}")
            fill_waitlist(c, b["room_id"])
    word = "approved" if d.approve else "rejected"
    if b["employee_email"]:
        bg.add_task(send_mail, b["employee_email"], f"Booking {word}: {b['title']}", f"Hi {b['employee_name']},\n\nAn admin {word} your booking.\n{slot}\n")
    return {"status": "confirmed" if d.approve else "rejected"}


def _reason(r, attendees, want, fav):
    bits = [f"Seats {r['capacity']} for {attendees} people ({r['spare_seats']} spare)"]
    if want:
        bits.append("has all the amenities you asked for")
    if not r["extras"]:
        bits.append("no unnecessary extras")
    if fav:
        bits.append("one of your favorites")
    if r["needs_approval"]:
        bits.append("needs admin approval")
    return ". ".join(bits) + "."


@app.get("/api/rooms/recommend")
def recommend(attendees: int, start_time: dt.datetime, end_time: dt.datetime, amenities: str = "", request: Request = None):
    if attendees < 1:
        raise HTTPException(422, "Enter at least 1 participant.")
    if end_time <= start_time:
        raise HTTPException(422, "End time must be later than start time.")
    if start_time < dt.datetime.now():
        raise HTTPException(422, "Pick a time in the future.")
    want = [a.strip().lower() for a in amenities.split(",") if a.strip()]
    with engine.connect() as c:
        free = free_rooms(c, start_time, end_time, attendees)
        favs = {r["room_id"] for r in q(c, "select room_id from favorites where user_id = :u", u=request.state.user["id"])}
    ranked = []
    for r in free:
        have = [a.strip().lower() for a in r["amenities"].split(",") if a.strip()]
        r["missing"] = [w for w in want if not any(w in h for h in have)]
        r["extras"] = [h for h in have if not any(w in h for w in want)]
        r["spare_seats"] = r["capacity"] - attendees
        r["score"] = r["spare_seats"] + 0.5 * len(r["extras"]) - (2 if r["id"] in favs else 0) + 100 * len(r["missing"])
        r["reason"] = _reason(r, attendees, want, r["id"] in favs) if not r["missing"] else \
            f"Seats {r['capacity']} for {attendees} people, but it has no {', '.join(r['missing'])}."
        ranked.append(r)
    ranked.sort(key=lambda r: r["score"])
    full = [r for r in ranked if not r["missing"]]
    return {"best": full[0] if full else None, "others": full[1:3],
            "partial": [] if full else ranked[:3]}


@app.get("/api/config")
def config():
    return {"grace_minutes": RELEASE_MIN}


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
             date_from: dt.date | None = None, date_to: dt.date | None = None, employee: str = "", mine: bool = False, request: Request = None):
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
    if mine:
        conds.append("(b.user_id = :u or exists(select 1 from booking_invites i where i.booking_id = b.id and i.user_id = :u))"); p["u"] = request.state.user["id"]
    with engine.connect() as c:
        return q(c, f"""select b.*, r.name room_name, r.capacity room_capacity, r.location, (select coalesce(string_agg(u.name, ', '), '') from booking_invites i join users u on u.id = i.user_id where i.booking_id = b.id) invitee_names, array(select user_id from booking_invites where booking_id = b.id) invitee_ids from bookings b
            join rooms r on r.id = b.room_id where {' and '.join(conds)} order by b.start_time""", **p)


COLS = "room_id, employee_name, employee_email, title, attendees, start_time, end_time"
VALS = ":room_id, :employee_name, :employee_email, :title, :attendees, :start_time, :end_time"
RACE = {"message": "That slot was just taken by someone else. Pick another time.", "alternatives": []}


def insert_one(b: BookingIn, uid, status="confirmed"):
    with engine.begin() as c:
        validate(c, b)
        d = b.model_dump(exclude={"repeat_weeks", "invitees", "equipment"})
        row = q(c, f"insert into bookings ({COLS}, agenda, user_id, status, equipment) "
                   f"values ({VALS}, :agenda, :user_id, :status, :equipment) returning *",
                user_id=uid, status=status, equipment=", ".join(b.equipment), **d)[0]
        set_invites(c, row["id"], b.invitees, uid)
        return row


@app.post("/api/bookings", status_code=201)
def create(b: BookingIn, bg: BackgroundTasks, request: Request):
    u = request.state.user
    b = b.model_copy(update={"employee_name": u["name"], "employee_email": u["email"]})
    with engine.connect() as c0:
        need = q(c0, "select needs_approval from rooms where id = :i", i=b.room_id)
    pend = u["role"] != "admin" and (bool(b.equipment) or bool(need and need[0]["needs_approval"]))
    status = "pending" if pend else "confirmed"
    head = "Approval requested" if pend else "Booking confirmed"
    line = "Your booking is waiting for admin approval." if pend else "{line}"
    try:
        first = insert_one(b, u["id"], status)
    except IntegrityError:
        raise HTTPException(409, RACE)
    made, skipped = 1, []
    for i in range(1, b.repeat_weeks + 1):
        w = dt.timedelta(weeks=i)
        n = b.model_copy(update={"start_time": b.start_time + w, "end_time": b.end_time + w})
        try:
            insert_one(n, u["id"], status); made += 1
        except HTTPException as e:
            why = e.detail["message"] if isinstance(e.detail, dict) else e.detail
            skipped.append({"date": f"{n.start_time:%Y-%m-%d}", "reason": why})
        except IntegrityError:
            skipped.append({"date": f"{n.start_time:%Y-%m-%d}", "reason": "Slot was just taken."})
    rn = room_name(b.room_id)
    with engine.begin() as c:
        audit(c, u["email"], "booking.create", f"{b.title} · {rn} · {first['start_time']:%d %b %H:%M}" + (f" (+{made - 1} weekly)" if made > 1 else ""))
        push(c, u["id"], f"{head}: {b.title} · {rn} · {first['start_time']:%a %d %b %H:%M}")
        if pend:
            for adm in q(c, "select id from users where role = 'admin'"):
                push(c, adm["id"], f"Approval needed: {u['name']} requested '{b.title}' in {rn} ({first['start_time']:%a %d %b %H:%M}).")
        invited = q(c, "select id, name, email from users where id = any(:ids) and id <> :o", ids=list(set(b.invitees)) or [0], o=u["id"])
        for p in invited:
            push(c, p["id"], f"{u['name']} invited you to '{b.title}' in {rn} ({first['start_time']:%a %d %b %H:%M}).")
            bg.add_task(send_mail, p["email"], f"Invitation: {b.title}",
                        f"Hi {p['name']},\n\n{u['name']} invited you to a meeting.\nRoom: {rn}\nWhen: {when(first)}\nAgenda: {b.agenda or 'None'}\n")
    extra = ""
    if b.repeat_weeks:
        extra = f"\nWeekly series: {made} booked" + (f", skipped (conflicts): {', '.join(x['date'] for x in skipped)}" if skipped else "")
    bg.add_task(send_mail, u["email"], f"{head}: {b.title}",
                f"Hi {u['name']},\n\n{line}\nRoom: {rn}\nWhen: {when(first)}\nAttendees: {b.attendees}{extra}\n")
    return {**first, "created": made, "skipped": skipped}


@app.put("/api/bookings/{bid}")
def update(bid: int, b: BookingIn, bg: BackgroundTasks, request: Request):
    u = request.state.user
    try:
        with engine.begin() as c:
            cur = q(c, "select * from bookings where id = :i", i=bid)
            if not cur:
                raise HTTPException(404, "Booking not found.")
            own(u, cur[0])
            b = b.model_copy(update={"employee_name": cur[0]["employee_name"], "employee_email": cur[0]["employee_email"]})
            validate(c, b, exclude=bid)
            row = q(c, "update bookings set room_id=:room_id, employee_name=:employee_name, employee_email=:employee_email, "
                       "title=:title, agenda=:agenda, equipment=:equipment, attendees=:attendees, start_time=:start_time, end_time=:end_time, reminder_sent=false "
                       "where id=:i returning *", i=bid, equipment=", ".join(b.equipment),
                     **b.model_dump(exclude={"repeat_weeks", "invitees", "equipment"}))[0]
            set_invites(c, bid, b.invitees, cur[0]["user_id"])
            audit(c, u["email"], "booking.update", f"{b.title} · {when(row)}")
            if cur[0]["user_id"] and cur[0]["user_id"] != u["id"]:
                push(c, cur[0]["user_id"], f"{u['name']} changed your booking '{b.title}'. It is now {when(row)}.")
    except IntegrityError:
        raise HTTPException(409, RACE)
    if row["employee_email"]:
        bg.add_task(send_mail, row["employee_email"], f"Booking updated: {row['title']}",
                    f"Hi {row['employee_name']},\n\nYour booking was updated.\nRoom: {room_name(row['room_id'])}\nWhen: {when(row)}\n")
    return row


@app.delete("/api/bookings/{bid}", status_code=204)
def cancel(bid: int, bg: BackgroundTasks, request: Request):
    u = request.state.user
    with engine.begin() as c:
        old = q(c, "select b.*, r.name room_name from bookings b join rooms r on r.id = b.room_id where b.id = :i", i=bid)
        if not old:
            raise HTTPException(404, "Booking not found.")
        own(u, old[0])
        c.execute(text("delete from bookings where id = :i"), {"i": bid})
        audit(c, u["email"], "booking.cancel", f"{old[0]['title']} · {old[0]['room_name']} · {old[0]['start_time']:%d %b %H:%M}")
        if old[0]["user_id"] and old[0]["user_id"] != u["id"]:
            push(c, old[0]["user_id"], f"{u['name']} cancelled your booking '{old[0]['title']}' ({old[0]['room_name']}, {old[0]['start_time']:%a %d %b %H:%M}).")
        fill_waitlist(c, old[0]["room_id"])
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
        unav = q(c, "select count(*) n from rooms where unavailable")[0]["n"]
    return {"total_rooms": total, "bookings_today": today, "occupied": len(busy),
            "available": max(0, total - len(busy) - unav), "occupied_room_ids": busy}

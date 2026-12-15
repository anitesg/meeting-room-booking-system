import os
import html
import resend
from datetime import datetime, date, time, timedelta
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text, func
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.exc import IntegrityError
from database import Base, engine, get_db
from models import Room, Booking
from schemas import RoomOut, BookingIn, BookingOut, DashboardOut

app = FastAPI(title="Meeting Room Booking API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

RESEND_API_KEY = os.getenv("RESEND_API_KEY")

if RESEND_API_KEY:
    resend.api_key = RESEND_API_KEY

def send_booking_email(booking, action):
    if not RESEND_API_KEY:
        print("Resend API key is missing. Email not sent.")
        return

    try:
        subject = f"Meeting booking {action.capitalize()}"

        employee = html.escape(booking.employee_name)
        meeting = html.escape(booking.meeting_title)
        room = html.escape(booking.room.name)

        email_body = f"""
        <h2>Meeting Booking {action.capitalize()}</h2>
        <p>Hello {employee},</p>
        <p>Your meeting booking has been {action}.</p>
        <ul>
            <li><b>Meeting:</b> {meeting}</li>
            <li><b>Room:</b> {room}</li>
            <li><b>Start:</b> {booking.start_at}</li>
            <li><b>End:</b> {booking.end_at}</li>
            <li><b>Attendees:</b> {booking.attendees}</li>
        </ul>
        <p>Thank you for using Meeting Room Booking System.</p>
        """

        result = resend.Emails.send({
            "from": "Meeting Room Booking <onboarding@resend.dev>",
            "to": [str(booking.email)],
            "subject": subject,
            "html": email_body
        })

        print("Booking email sent:", result)

    except Exception as e:
        print("Email sending failed:", str(e))
@app.on_event("startup")
def startup():
    # The exclusion constraint prevents overlapping reservations in one room,
    # including simultaneous requests. [start, end) allows back-to-back meetings.
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS btree_gist"))
        Base.metadata.create_all(bind=conn)
        conn.execute(text("""
            DO $$ BEGIN
              ALTER TABLE bookings ADD CONSTRAINT no_room_booking_overlap
              EXCLUDE USING gist (
                room_id WITH =,
                tsrange(start_at, end_at, '[)') WITH &&
              );
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        """))

def validate_booking(data: BookingIn, db: Session):
    room = db.query(Room).filter(Room.id == data.room_id).first()
    if not room:
        raise HTTPException(404, "Meeting room not found")
    now = datetime.now()
    if data.start_at < now:
        raise HTTPException(400, "Bookings cannot be made for a past date or time")
    if data.end_at <= data.start_at:
        raise HTTPException(400, "End time must be later than start time")
    if data.attendees > room.capacity:
        raise HTTPException(400, f"Attendees exceed room capacity ({room.capacity})")
    return room

@app.get("/api/rooms", response_model=list[RoomOut])
def list_rooms(min_capacity: int | None = Query(default=None, ge=1), db: Session = Depends(get_db)):
    q = db.query(Room)
    if min_capacity is not None:
        q = q.filter(Room.capacity >= min_capacity)
    return q.order_by(Room.name).all()

@app.get("/api/bookings", response_model=list[BookingOut])
def list_bookings(
    booking_date: date | None = None,
    room_id: int | None = None,
    upcoming: bool = True,
    db: Session = Depends(get_db)
):
    q = db.query(Booking).options(joinedload(Booking.room))
    if upcoming:
        q = q.filter(Booking.start_at >= datetime.now())
    if booking_date:
        q = q.filter(Booking.start_at >= datetime.combine(booking_date, time.min),
                     Booking.start_at < datetime.combine(booking_date + timedelta(days=1), time.min))
    if room_id:
        q = q.filter(Booking.room_id == room_id)
    return q.order_by(Booking.start_at).all()


@app.post("/api/bookings", response_model=BookingOut, status_code=201)
def create_booking(data: BookingIn, db: Session = Depends(get_db)):
    validate_booking(data, db)

    booking = Booking(**data.model_dump())
    db.add(booking)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This room is already booked for the selected time")

    saved_booking = (
        db.query(Booking)
        .options(joinedload(Booking.room))
        .filter(Booking.id == booking.id)
        .one()
    )

    send_booking_email(saved_booking, "created")

    return saved_booking



@app.put("/api/bookings/{booking_id}", response_model=BookingOut)
def update_booking(booking_id: int, data: BookingIn, db: Session = Depends(get_db)):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()

    if not booking:
        raise HTTPException(404, "Booking not found")

    validate_booking(data, db)

    for key, value in data.model_dump().items():
        setattr(booking, key, value)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This room is already booked for the selected time")

    updated_booking = (
        db.query(Booking)
        .options(joinedload(Booking.room))
        .filter(Booking.id == booking_id)
        .one()
    )

    send_booking_email(updated_booking, "updated")

    return updated_booking

@app.delete("/api/bookings/{booking_id}", status_code=204)
def delete_booking(booking_id: int, db: Session = Depends(get_db)):
    booking = (
        db.query(Booking)
        .options(joinedload(Booking.room))
        .filter(Booking.id == booking_id)
        .first()
    )

    if not booking:
        raise HTTPException(404, "Booking not found")

    send_booking_email(booking, "cancelled")

    db.delete(booking)
    db.commit()

@app.get("/api/dashboard", response_model=DashboardOut)
def dashboard(db: Session = Depends(get_db)):
    now = datetime.now()
    today_start = datetime.combine(date.today(), time.min)
    tomorrow = today_start + timedelta(days=1)
    total_rooms = db.query(func.count(Room.id)).scalar() or 0
    bookings_today = db.query(func.count(Booking.id)).filter(
        Booking.start_at >= today_start, Booking.start_at < tomorrow
    ).scalar() or 0
    occupied = db.query(func.count(func.distinct(Booking.room_id))).filter(
        Booking.start_at <= now, Booking.end_at > now
    ).scalar() or 0
    return DashboardOut(total_rooms=total_rooms, bookings_today=bookings_today,
                        occupied_rooms=occupied, available_rooms=total_rooms-occupied)

@app.post("/api/seed")
def seed_rooms(db: Session = Depends(get_db)):
    if db.query(Room).count() == 0:
        db.add_all([
            Room(name="Orchid", capacity=4, location="Block A, Floor 1"),
            Room(name="Maple", capacity=6, location="Block A, Floor 2"),
            Room(name="Cedar", capacity=8, location="Block B, Floor 1"),
            Room(name="Pine", capacity=10, location="Block B, Floor 2"),
            Room(name="Conference Hall", capacity=20, location="Block C, Ground Floor"),
        ])
        db.commit()
    return {"message": "Sample rooms are ready"}

from datetime import datetime, date, time
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import and_, func
from sqlalchemy.exc import IntegrityError
from .database import Base, engine, get_db
from .models import Room, Booking
from .schemas import RoomOut, BookingIn, BookingOut, DashboardOut
from .seed import seed_rooms

app = FastAPI(title="Meeting Room Booking API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5177",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    # Needed for PostgreSQL GiST equality support on integer room_id.
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS btree_gist")
    Base.metadata.create_all(bind=engine)
    from .database import SessionLocal
    db = SessionLocal()
    try:
        seed_rooms(db)
    finally:
        db.close()

@app.get("/")
def root():
    return {"message": "Meeting Room Booking API is running"}

@app.get("/api/rooms", response_model=list[RoomOut])
def list_rooms(min_capacity: int | None = Query(default=None, ge=1), db: Session = Depends(get_db)):
    query = db.query(Room)
    if min_capacity is not None:
        query = query.filter(Room.capacity >= min_capacity)
    return query.order_by(Room.capacity, Room.name).all()

def validate_booking(payload: BookingIn, db: Session, exclude_id: int | None = None):
    now = datetime.now()
    if payload.start_at.tzinfo is not None or payload.end_at.tzinfo is not None:
        raise HTTPException(400, "Please send local date/time values without a timezone offset.")
    if payload.start_at <= now:
        raise HTTPException(400, "Bookings cannot be made for a past date or time.")
    if payload.end_at <= payload.start_at:
        raise HTTPException(400, "End time must be later than start time.")

    room = db.query(Room).filter(Room.id == payload.room_id).first()
    if not room:
        raise HTTPException(404, "Meeting room not found.")
    if payload.attendees > room.capacity:
        raise HTTPException(400, f"Attendees ({payload.attendees}) exceed room capacity ({room.capacity}).")

    conflicts = db.query(Booking).filter(
        Booking.room_id == payload.room_id,
        Booking.start_at < payload.end_at,
        Booking.end_at > payload.start_at,
    )
    if exclude_id is not None:
        conflicts = conflicts.filter(Booking.id != exclude_id)
    if conflicts.first():
        raise HTTPException(409, "This room is already booked during the selected time.")

@app.get("/api/bookings", response_model=list[BookingOut])
def list_bookings(
    date_filter: date | None = Query(default=None, alias="date"),
    room_id: int | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(Booking).options(joinedload(Booking.room))
    if date_filter:
        day_start = datetime.combine(date_filter, time.min)
        day_end = datetime.combine(date_filter, time.max)
        query = query.filter(Booking.start_at <= day_end, Booking.end_at >= day_start)
    if room_id:
        query = query.filter(Booking.room_id == room_id)
    return query.order_by(Booking.start_at).all()

@app.post("/api/bookings", response_model=BookingOut, status_code=201)
def create_booking(payload: BookingIn, db: Session = Depends(get_db)):
    validate_booking(payload, db)
    booking = Booking(**payload.model_dump())
    db.add(booking)
    try:
        db.commit()
        db.refresh(booking)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This room was booked by another request for the selected time.")
    return db.query(Booking).options(joinedload(Booking.room)).filter(Booking.id == booking.id).first()

@app.put("/api/bookings/{booking_id}", response_model=BookingOut)
def update_booking(booking_id: int, payload: BookingIn, db: Session = Depends(get_db)):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(404, "Booking not found.")
    validate_booking(payload, db, exclude_id=booking_id)
    for key, value in payload.model_dump().items():
        setattr(booking, key, value)
    try:
        db.commit()
        db.refresh(booking)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This room was booked by another request for the selected time.")
    return db.query(Booking).options(joinedload(Booking.room)).filter(Booking.id == booking_id).first()

@app.delete("/api/bookings/{booking_id}", status_code=204)
def cancel_booking(booking_id: int, db: Session = Depends(get_db)):
    booking = db.query(Booking).filter(Booking.id == booking_id).first()
    if not booking:
        raise HTTPException(404, "Booking not found.")
    db.delete(booking)
    db.commit()
    return None

@app.get("/api/dashboard", response_model=DashboardOut)
def dashboard(db: Session = Depends(get_db)):
    now = datetime.now()
    today_start = datetime.combine(date.today(), time.min)
    tomorrow_start = datetime.combine(date.today().fromordinal(date.today().toordinal() + 1), time.min)
    total_rooms = db.query(func.count(Room.id)).scalar() or 0
    bookings_today = db.query(func.count(Booking.id)).filter(
        Booking.start_at >= today_start, Booking.start_at < tomorrow_start
    ).scalar() or 0
    occupied_ids = db.query(Booking.room_id).filter(
        Booking.start_at <= now, Booking.end_at > now
    ).distinct().all()
    occupied_rooms = len(occupied_ids)
    return DashboardOut(
        total_rooms=total_rooms,
        bookings_today=bookings_today,
        occupied_rooms=occupied_rooms,
        available_rooms=max(total_rooms - occupied_rooms, 0),
    )


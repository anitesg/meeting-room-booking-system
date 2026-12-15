from sqlalchemy import Integer, String, DateTime, ForeignKey, CheckConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from .database import Base

class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    location: Mapped[str] = mapped_column(String(150), nullable=False)
    bookings = relationship("Booking", back_populates="room")

    __table_args__ = (CheckConstraint("capacity > 0", name="ck_room_capacity_positive"),)

class Booking(Base):
    __tablename__ = "bookings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    employee_name: Mapped[str] = mapped_column(String(120), nullable=False)
    meeting_title: Mapped[str] = mapped_column(String(180), nullable=False)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False)
    start_at: Mapped[object] = mapped_column(DateTime(timezone=False), nullable=False)
    end_at: Mapped[object] = mapped_column(DateTime(timezone=False), nullable=False)
    attendees: Mapped[int] = mapped_column(Integer, nullable=False)

    room = relationship("Room", back_populates="bookings")

    __table_args__ = (
        CheckConstraint("end_at > start_at", name="ck_booking_valid_time"),
        CheckConstraint("attendees > 0", name="ck_booking_attendees_positive"),
        ExcludeConstraint(
            (text("room_id"), "="),
            (text("tsrange(start_at, end_at, '[)')"), "&&"),
            using="gist",
            name="excl_room_booking_overlap",
        ),
    )

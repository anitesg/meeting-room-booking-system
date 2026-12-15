
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, CheckConstraint
from sqlalchemy.orm import relationship
from database import Base


class Room(Base):
    __tablename__ = "rooms"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    capacity = Column(Integer, nullable=False)
    location = Column(String(150), nullable=False)

    __table_args__ = (
        CheckConstraint("capacity > 0", name="positive_room_capacity"),
    )

    bookings = relationship("Booking", back_populates="room")


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True, index=True)
    employee_name = Column(String(120), nullable=False)
    email = Column(String(255), nullable=True)
    meeting_title = Column(String(200), nullable=False)
    room_id = Column(Integer, ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False)
    start_at = Column(DateTime, nullable=False)
    end_at = Column(DateTime, nullable=False)
    attendees = Column(Integer, nullable=False)

    room = relationship("Room", back_populates="bookings")

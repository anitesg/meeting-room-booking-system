
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, EmailStr


class RoomOut(BaseModel):
    id: int
    name: str
    capacity: int
    location: str

    model_config = ConfigDict(from_attributes=True)


class BookingIn(BaseModel):
    employee_name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    meeting_title: str = Field(min_length=1, max_length=200)
    room_id: int
    start_at: datetime
    end_at: datetime
    attendees: int = Field(ge=1)


class BookingOut(BookingIn):
    id: int
    room: RoomOut

    model_config = ConfigDict(from_attributes=True)


class DashboardOut(BaseModel):
    total_rooms: int
    bookings_today: int
    occupied_rooms: int
    available_rooms: int

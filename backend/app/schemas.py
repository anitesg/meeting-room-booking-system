from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict

class RoomOut(BaseModel):
    id: int
    name: str
    capacity: int
    location: str
    model_config = ConfigDict(from_attributes=True)

class BookingIn(BaseModel):
    employee_name: str = Field(min_length=2, max_length=120)
    meeting_title: str = Field(min_length=2, max_length=180)
    room_id: int
    start_at: datetime
    end_at: datetime
    attendees: int = Field(ge=1)

class BookingOut(BaseModel):
    id: int
    employee_name: str
    meeting_title: str
    room_id: int
    start_at: datetime
    end_at: datetime
    attendees: int
    room: RoomOut
    model_config = ConfigDict(from_attributes=True)

class DashboardOut(BaseModel):
    total_rooms: int
    bookings_today: int
    occupied_rooms: int
    available_rooms: int

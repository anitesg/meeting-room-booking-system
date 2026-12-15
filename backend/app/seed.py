from sqlalchemy.orm import Session
from .models import Room

SAMPLE_ROOMS = [
    {"name": "Orion", "capacity": 4, "location": "Floor 1"},
    {"name": "Phoenix", "capacity": 6, "location": "Floor 1"},
    {"name": "Atlas", "capacity": 8, "location": "Floor 2"},
    {"name": "Nova", "capacity": 10, "location": "Floor 2"},
    {"name": "Summit", "capacity": 16, "location": "Floor 3"},
]

def seed_rooms(db: Session):
    if db.query(Room).count() == 0:
        db.add_all([Room(**room) for room in SAMPLE_ROOMS])
        db.commit()

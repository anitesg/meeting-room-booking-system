# Meeting Room Booking System

A simple full-stack implementation of the Mirafra assignment.

## Stack
- React + Vite
- Python + FastAPI
- PostgreSQL + SQLAlchemy
- REST APIs

## Features
- List rooms and filter by seating capacity
- Create bookings with server-side validation
- Prevent overlapping bookings in the same room
- Reject past bookings, invalid time ranges, and attendee counts above room capacity
- View, filter, edit, and cancel bookings
- Dashboard: room count, today's bookings, occupied rooms, available rooms
- Five sample rooms
- PostgreSQL exclusion constraint to protect against simultaneous conflicting requests

## 1. Start PostgreSQL

The easiest option is Docker:

```bash
docker compose up -d db
```

Or use an existing PostgreSQL server and update `DATABASE_URL` in `backend/.env`.

## 2. Start the backend

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload
```

On macOS/Linux, use `cp .env.example .env` instead of `copy`.

API docs: http://localhost:8000/docs

The backend creates tables and inserts five sample rooms on first startup.

## 3. Start the frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (normally http://localhost:5173).

## Important implementation notes
- All timestamps are treated as the same local timezone, as required by the assignment. The browser sends local date/time values; the backend stores them as PostgreSQL timestamps.
- The backend is the source of truth for every critical validation.
- Booking intervals use `[start, end)` semantics, so a meeting ending at 10:00 and another starting at 10:00 do not conflict.
- A PostgreSQL GiST exclusion constraint is added for room/time overlap protection. This also protects against two requests arriving at nearly the same time. The `btree_gist` extension must be available; PostgreSQL commonly supports it as an extension.
- For a production deployment, add migrations (Alembic), authentication/authorization, audit logging, and explicit timezone handling.

## Main API endpoints
- `GET /api/rooms?min_capacity=...`
- `GET /api/bookings?date=YYYY-MM-DD&room_id=...`
- `POST /api/bookings`
- `PUT /api/bookings/{booking_id}`
- `DELETE /api/bookings/{booking_id}`
- `GET /api/dashboard`

## Submission checklist
- Source code: `backend/` and `frontend/`
- Database schema: SQLAlchemy models in `backend/app/models.py`
- Sample rooms: `backend/app/seed.py`
- Setup: this README

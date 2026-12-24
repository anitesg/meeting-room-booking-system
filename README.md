
# Room Board: Meeting Room Booking System
React (Vite) + FastAPI + PostgreSQL.

## Run with Docker (easiest)
    docker compose up --build
App: http://localhost:5173 · API docs: http://localhost:8000/docs
The schema and 6 sample rooms are created automatically on backend start (`backend/app/schema.sql`).

## Run without Docker
    docker compose up -d db
    cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
    uvicorn app.main:app --reload
    cd ../frontend && npm install && npm run dev

## Design decisions
- All validation lives in the backend (`validate()` in `main.py`): past time, end after start, capacity, overlap. Status codes: 404, 422, 409.
- Overlaps are also blocked by a PostgreSQL exclusion constraint (`no_overlap`), so simultaneous requests cannot double-book a room. Back-to-back meetings (10:00 end, 10:00 start) are allowed.
- On a conflict the API returns free rooms that fit the attendee count; the UI offers them as one-click alternatives.
- Editing re-runs the same validation and ignores the booking's own slot.

## Assumptions and limitations
- No authentication; one local time zone; bookings must start and end on the same date.
- Cancelling deletes the booking (no history). Schema is created with SQL at startup, not Alembic migrations.
- Not included: calendar-drag UI, automated tests, recurring bookings.

## Added features
- Calendar tab: weekly view per room. Click an empty slot to book it, click a meeting to edit it.
- Recurring bookings: choose "Weekly, N more weeks" in the booking form. Conflicting weeks are skipped and reported.
- Conflict tests (need the database running): `docker compose exec backend python -m pytest -q`
  Note: the tests delete all bookings, so run them on a demo database.
- Rules: bookings only 08:00-20:00, same day, max 4 hours (enforced in `validate()`).
- Rooms: filter by amenity, and "Next free slot" finds the earliest free hour in the next 14 days.
- Bookings: "My bookings" filters by employee name.
- Dashboard: Peak hours chart and busiest rooms (`/api/analytics`).

## Email notifications
- Confirmation on booking (one summary email for a weekly series), an email when a booking is edited or cancelled, and a reminder 15 minutes before the meeting starts. The email address is required and must be verified with a 6-digit code before a booking is saved.
- Local testing: Docker Compose starts Mailpit. Open http://localhost:8025 to see every email the app sends. No account needed.
- With no `SMTP_HOST` the email text is only written to the backend log. Sending runs in the background and a failed email never blocks a booking.

## Email verification and real inboxes
- Booking form: enter your email, click "Send verification code", type the 6-digit code, then book. Codes last 10 minutes, allow 5 attempts, and a verified address stays valid for 30 minutes. Editing a booking only needs a new code if the email is changed.
- Real inboxes: copy `.env.example` to `.env`, fill in your SMTP details (Gmail needs an app password), and run `docker compose up --build`. Without `.env`, all emails go to Mailpit at http://localhost:8025.
- Limitation: verification proves access to the inbox for that session; there is still no login, so anyone can book under any name.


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

## Images, rooms, check-in, QR, CSV
- Images: `frontend/public/banner.svg` (dashboard banner) and `pattern.svg` (sidebar texture) are simple generated illustrations, and rooms without a photo get a generated picture. To use real photos, download free ones (Unsplash or Pexels), put them in `frontend/public/rooms/`, set a room's "Photo URL" to `/rooms/name.jpg`, and replace `banner.svg` (change the filename in `styles.css` if it is a .jpg). Credit the photo sources here.
- Rooms page: add, edit and delete rooms. A room with upcoming bookings cannot be deleted, and capacity cannot drop below an upcoming booking's attendees.
- Check-in: the Check in button appears 10 minutes before the start until 10 minutes after. If nobody checks in within 10 minutes of the start, the booking is cancelled, the room is freed and the organizer is emailed (the check runs every minute).
- QR code: the Rooms page QR button shows a code that opens the booking form for that room. For phones to open it, view the app at your computer's network address (for example http://192.168.1.5:5173) before generating the code.
- Bookings page: Export CSV downloads the bookings currently shown (filters apply).

## Accounts and roles (start here)
- Run `start.bat` (Windows) or `./start.sh` (Mac/Linux), or `docker compose up --build`, then open http://localhost:5173. Docker Desktop must be running.
- Demo logins: **admin@roomboard.com / admin123** (admin) and **employee@roomboard.com / employee123** (employee). Change them before any real use. Set `JWT_SECRET` in `.env` for a real deployment.
- Register: name, email, a 6-digit code emailed to that address (shown in Mailpit at http://localhost:8025 locally), and a password. Passwords are hashed with PBKDF2; sessions use a signed JWT valid for 12 hours.
- Roles: employees book rooms and manage only their own bookings. Admins also add, edit and delete rooms, manage user roles and see the activity log.
- Bookings are made under the logged-in person's name and email (no typing), so confirmation emails go to the account email.
- Extras: Users page (admins), Activity log (admins), "Add to calendar" .ics download, change password, "Only my bookings" filter.
- Limitation: no password reset or account lockout yet.

## Latest additions
- Calendar: drag across free time (30-minute steps) to book it; click a meeting to edit.
- Notification bell: booking confirmed, someone else changed or cancelled your booking, room released, reminder, and waitlist alerts (checked every 30 seconds).
- Rooms: star your favorite rooms (they sort first) and search by name or location.
- Waitlist: when a slot is taken, "Join the waitlist for this slot". When that exact slot becomes completely free (cancellation or no-show release) you get a bell notification. Manage entries under Bookings > My waitlist.

## Strong extras
- Real 3D meeting room (three.js) on the login page that follows the mouse. If WebGL is unavailable the CSS 3D scene is used.
- Approval flow: rooms marked "Bookings need admin approval" (Kalam by default; admins can toggle it in Edit room) and any booking with equipment requests wait as Pending. Admins get a bell notification and Approve / Reject buttons under Bookings. Pending bookings hold the slot, are not checked in or auto-released, and rejecting frees the slot (and alerts the waitlist). Admin bookings are confirmed instantly.
- Equipment requests: Catering, Extra chairs, Projector setup, Video call setup.
- Agenda or notes on every booking, shown in the list.
- Invite colleagues: invited people get a bell notification and email, and the booking appears under their "Only my bookings" filter.

## Smart room recommendation ("Find best room")
- Rooms page > "Find your best meeting room": enter participants, date, start and end time and the amenities you need.
- `GET /api/rooms/recommend` keeps only rooms that are free in that window and big enough, then ranks them: fewest spare seats first, a small penalty for unneeded extra amenities, and a bonus for your favorite rooms. A room missing a requested amenity is only shown when nothing matches everything.
- The best match shows why it was chosen and a "Book this room" button that opens the booking form already filled in.

## Interactive floor map
- Sidebar > Floor map: a plan of the office with every room drawn as a clickable block. Green = available, red = occupied, grey (hatched) = unavailable.
- Use the date and time boxes to see the office at any moment; "Live (now)" follows the clock and refreshes every 30 seconds.
- Click a room to see its capacity, location, amenities, the booking in progress (title, organizer, time, agenda), the day's schedule, and a "Book this room" button that opens the form prefilled.
- Admins mark a room unavailable (maintenance or closed) in Rooms > Edit room. Unavailable rooms are grey, cannot be booked, and are skipped by "Find best room".
- Layout: the largest rooms get the largest spots on the plan; extra rooms continue in a row below.

## Check-in, countdown and auto-release
- Lifecycle: Pending (if approval is needed) -> Confirmed -> Checked in -> ends, or Confirmed -> Released if nobody checks in.
- Check-in opens 10 minutes before the start and closes after the grace period (default 10 minutes, set `CHECKIN_GRACE_MINUTES` in `.env`).
- Countdowns: "Starts in...", "Check in within 07:42 or the room is released", then "Ends in..." once you are checked in. Your own meeting appears as a card at the top of the dashboard with a Check in button.
- Auto-release: a background job runs every 30 seconds and releases unclaimed bookings with one atomic `DELETE ... RETURNING`, so a last-second check-in and the release can never both win. Each release is written to the activity log, the organizer gets a bell notification and an email, and anyone on the waitlist for that slot is alerted.
- Pending (not yet approved) bookings are never auto-released.

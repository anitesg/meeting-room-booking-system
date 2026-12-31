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


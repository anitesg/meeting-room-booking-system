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
## Accounts and roles (start here)
- Run `start.bat` (Windows) or `./start.sh` (Mac/Linux), or `docker compose up --build`, then open http://localhost:5173. Docker Desktop must be running.
- Demo logins: **admin@roomboard.com / admin123** (admin) and **employee@roomboard.com / employee123** (employee). Change them before any real use. Set `JWT_SECRET` in `.env` for a real deployment.
- Register: name, email, a 6-digit code emailed to that address (shown in Mailpit at http://localhost:8025 locally), and a password. Passwords are hashed with PBKDF2; sessions use a signed JWT valid for 12 hours.
- Roles: employees book rooms and manage only their own bookings. Admins also add, edit and delete rooms, manage user roles and see the activity log.
- Bookings are made under the logged-in person's name and email (no typing), so confirmation emails go to the account email.
- Extras: Users page (admins), Activity log (admins), "Add to calendar" .ics download, change password, "Only my bookings" filter.
- Limitation: no password reset or account lockout yet.



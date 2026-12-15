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


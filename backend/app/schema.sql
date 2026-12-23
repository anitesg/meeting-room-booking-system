CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE IF NOT EXISTS rooms (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) UNIQUE NOT NULL,
  capacity INT NOT NULL CHECK (capacity > 0),
  location VARCHAR(120) NOT NULL,
  amenities VARCHAR(200) NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  room_id INT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  employee_name VARCHAR(80) NOT NULL,
  title VARCHAR(120) NOT NULL,
  attendees INT NOT NULL CHECK (attendees > 0),
  start_time TIMESTAMP NOT NULL,
  end_time TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  CONSTRAINT no_overlap EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&)
);
CREATE INDEX IF NOT EXISTS idx_bookings_start ON bookings (start_time);
INSERT INTO rooms (name, capacity, location, amenities) VALUES
 ('Aryabhata', 4, 'Block A, Floor 1', 'TV screen'),
 ('Bhaskara', 6, 'Block A, Floor 2', 'Whiteboard, TV screen'),
 ('Charaka', 10, 'Block B, Floor 1', 'Projector, Video conferencing'),
 ('Dhruva', 14, 'Block B, Floor 2', 'Projector, Whiteboard'),
 ('Kalam', 20, 'Block C, Floor 3', 'Projector, Video conferencing, Mics'),
 ('Raman', 8, 'Block C, Floor 1', 'Whiteboard, Video conferencing')
ON CONFLICT (name) DO NOTHING;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS employee_email VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS email_verifications (email VARCHAR(120) PRIMARY KEY, code VARCHAR(6), expires_at TIMESTAMP, verified_until TIMESTAMP, sent_at TIMESTAMP, attempts INT NOT NULL DEFAULT 0);

-- Booking waitlist
CREATE TABLE IF NOT EXISTS booking_waitlist (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    employee_name VARCHAR(80) NOT NULL,
    employee_email VARCHAR(120) NOT NULL,
    title VARCHAR(120) NOT NULL,
    attendees INT NOT NULL CHECK (attendees > 0),
    start_time TIMESTAMP NOT NULL,
    end_time TIMESTAMP NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'waiting'
        CHECK (status IN ('waiting', 'notified', 'claimed', 'expired')),
    created_at TIMESTAMP NOT NULL DEFAULT now(),
    CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_waitlist_room_time
ON booking_waitlist (room_id, start_time, end_time, status);

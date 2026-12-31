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
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS image_url VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checked_in BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, name VARCHAR(80) NOT NULL, email VARCHAR(120) UNIQUE NOT NULL, password_hash VARCHAR(300) NOT NULL, role VARCHAR(10) NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','employee')), created_at TIMESTAMP NOT NULL DEFAULT now());
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS audit_log (id SERIAL PRIMARY KEY, at TIMESTAMP NOT NULL DEFAULT now(), actor VARCHAR(120) NOT NULL, action VARCHAR(40) NOT NULL, detail VARCHAR(300) NOT NULL);
CREATE TABLE IF NOT EXISTS favorites (user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, room_id INT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, PRIMARY KEY (user_id, room_id));
CREATE TABLE IF NOT EXISTS waitlist (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, room_id INT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, start_time TIMESTAMP NOT NULL, end_time TIMESTAMP NOT NULL, notified BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMP NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, message VARCHAR(300) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT now(), is_read BOOLEAN NOT NULL DEFAULT false);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS needs_approval BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'confirmed';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS agenda VARCHAR(1000) NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS equipment VARCHAR(200) NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS booking_invites (booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (booking_id, user_id));
UPDATE rooms SET needs_approval = true WHERE name = 'Kalam' AND NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'seed.approval');
INSERT INTO audit_log (actor, action, detail) SELECT 'system', 'seed.approval', 'Kalam requires approval' WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'seed.approval');
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS unavailable BOOLEAN NOT NULL DEFAULT false

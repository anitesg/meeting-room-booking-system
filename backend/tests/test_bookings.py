import datetime as dt

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app, engine, hash_pw, make_token, release_unclaimed

DAY = (dt.datetime.now() + dt.timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)


@pytest.fixture()
def client():
    with TestClient(app) as c:
        with engine.begin() as conn:
            conn.execute(text("delete from bookings"))
            conn.execute(text("delete from email_verifications"))
            conn.execute(text("delete from users where email like '%@example.com'"))
            uid = conn.execute(text("insert into users (name, email, password_hash, role) values ('Asha', 'asha@example.com', 'x', 'admin') returning id")).scalar()
        c.headers["Authorization"] = f"Bearer {make_token(uid)}"
        yield c


def room(c, name="Bhaskara"):
    return next(r for r in c.get("/api/rooms").json() if r["name"] == name)


def body(r, start, end, **kw):
    d = {"room_id": r["id"], "employee_name": "Asha", "employee_email": "asha@example.com", "title": "Sync", "attendees": 2,
         "start_time": (DAY + dt.timedelta(hours=start)).isoformat(),
         "end_time": (DAY + dt.timedelta(hours=end)).isoformat()}
    return {**d, **kw}


def test_booking_created(client):
    assert client.post("/api/bookings", json=body(room(client), 10, 11)).status_code == 201


def test_exact_overlap_rejected(client):
    r = room(client)
    client.post("/api/bookings", json=body(r, 10, 11))
    res = client.post("/api/bookings", json=body(r, 10, 11))
    assert res.status_code == 409 and res.json()["detail"]["alternatives"]


def test_partial_overlap_rejected(client):
    r = room(client)
    client.post("/api/bookings", json=body(r, 10, 11))
    assert client.post("/api/bookings", json=body(r, 10.5, 11.5)).status_code == 409


def test_back_to_back_allowed(client):
    r = room(client)
    client.post("/api/bookings", json=body(r, 10, 11))
    assert client.post("/api/bookings", json=body(r, 11, 12)).status_code == 201


def test_same_time_other_room_allowed(client):
    client.post("/api/bookings", json=body(room(client), 10, 11))
    assert client.post("/api/bookings", json=body(room(client, "Kalam"), 10, 11)).status_code == 201


def test_invalid_bookings(client):
    r = room(client)
    assert client.post("/api/bookings", json=body(r, 11, 10)).status_code == 422
    assert client.post("/api/bookings", json=body(r, -48, -47)).status_code == 422
    assert client.post("/api/bookings", json=body(r, 10, 11, attendees=r["capacity"] + 1)).status_code == 422


def test_edit_into_conflict_rejected_but_own_slot_ok(client):
    r = room(client)
    client.post("/api/bookings", json=body(r, 10, 11))
    b = client.post("/api/bookings", json=body(r, 11, 12)).json()
    assert client.put(f"/api/bookings/{b['id']}", json=body(r, 10.5, 11.5)).status_code == 409
    assert client.put(f"/api/bookings/{b['id']}", json=body(r, 11, 12, title="Renamed")).status_code == 200


def test_cancel_frees_slot(client):
    r = room(client)
    b = client.post("/api/bookings", json=body(r, 10, 11)).json()
    assert client.delete(f"/api/bookings/{b['id']}").status_code == 204
    assert client.post("/api/bookings", json=body(r, 10, 11)).status_code == 201


def test_recurring_skips_conflicting_week(client):
    r = room(client)
    client.post("/api/bookings", json={**body(r, 9, 10), "start_time": (DAY + dt.timedelta(days=7, hours=9)).isoformat(),
                                       "end_time": (DAY + dt.timedelta(days=7, hours=10)).isoformat()})
    res = client.post("/api/bookings", json=body(r, 9, 10, repeat_weeks=4)).json()
    assert res["created"] == 4 and len(res["skipped"]) == 1


def test_business_hours_and_max_duration(client):
    r = room(client)
    assert client.post("/api/bookings", json=body(r, 6, 7)).status_code == 422
    assert client.post("/api/bookings", json=body(r, 19, 21)).status_code == 422
    assert client.post("/api/bookings", json=body(r, 9, 14)).status_code == 422


def test_next_slot_found(client):
    assert client.get(f"/api/rooms/{room(client)['id']}/next-slot").status_code == 200


def _user(email, role="employee"):
    with engine.begin() as c:
        return c.execute(text("insert into users (name, email, password_hash, role) values ('Ravi', :e, :p, :r) returning id"),
                         {"e": email, "p": hash_pw("password123"), "r": role}).scalar()


def test_login_required():
    with TestClient(app) as anon:
        assert anon.get("/api/rooms").status_code == 401


def test_register_needs_verified_email_then_login_works(client, monkeypatch):
    sent = []
    monkeypatch.setattr("app.main.send_mail", lambda to, subject, body: sent.append(body))
    anon = TestClient(app)
    reg = {"name": "Meera", "email": "meera@example.com", "password": "password123"}
    assert anon.post("/api/auth/register", json=reg).status_code == 403
    assert anon.post("/api/email/send-code", json={"email": reg["email"]}).status_code == 200
    code = sent[0].split("code is ")[1][:6]
    assert anon.post("/api/email/verify", json={"email": reg["email"], "code": code}).status_code == 200
    assert anon.post("/api/auth/register", json=reg).status_code == 201
    assert anon.post("/api/auth/login", json={"email": reg["email"], "password": "wrong-password"}).status_code == 401
    assert anon.post("/api/auth/login", json={"email": reg["email"], "password": "password123"}).status_code == 200


def test_confirmation_email_goes_to_logged_in_user(client, monkeypatch):
    sent = []
    monkeypatch.setattr("app.main.send_mail", lambda to, subject, body: sent.append((to, subject)))
    client.post("/api/bookings", json=body(room(client), 10, 11))
    assert sent == [("asha@example.com", "Booking confirmed: Sync")]


def test_employee_cannot_touch_others_bookings_or_rooms(client):
    b = client.post("/api/bookings", json=body(room(client), 10, 11)).json()
    emp = TestClient(app)
    emp.headers["Authorization"] = f"Bearer {make_token(_user('ravi@example.com'))}"
    assert emp.delete(f"/api/bookings/{b['id']}").status_code == 403
    assert emp.post("/api/rooms", json={"name": "X", "capacity": 3, "location": "Y", "amenities": "", "image_url": ""}).status_code == 403
    assert emp.get("/api/activity").status_code == 403
    assert client.delete(f"/api/bookings/{b['id']}").status_code == 204


def test_activity_log_and_calendar_file(client):
    b = client.post("/api/bookings", json=body(room(client), 10, 11)).json()
    assert any(a["action"] == "booking.create" for a in client.get("/api/activity").json())
    res = client.get(f"/api/bookings/{b['id']}/calendar.ics")
    assert res.status_code == 200 and "BEGIN:VEVENT" in res.text


def test_room_management(client):
    new = {"name": "Test Room", "capacity": 5, "location": "Annex", "amenities": "", "image_url": ""}
    res = client.post("/api/rooms", json=new)
    assert res.status_code == 201 and client.post("/api/rooms", json=new).status_code == 409
    rid = res.json()["id"]
    b = client.post("/api/bookings", json=body({"id": rid}, 10, 11)).json()
    assert client.delete(f"/api/rooms/{rid}").status_code == 409
    assert client.delete(f"/api/bookings/{b['id']}").status_code == 204
    assert client.delete(f"/api/rooms/{rid}").status_code == 204


def _insert(r, start, end):
    with engine.begin() as c:
        return c.execute(text("insert into bookings (room_id, employee_name, employee_email, title, attendees, start_time, end_time) "
                              "values (:r, 'A', 'asha@example.com', 'T', 1, :s, :e) returning id"), {"r": r["id"], "s": start, "e": end}).scalar()


def test_check_in_window(client):
    r = room(client)
    far = client.post("/api/bookings", json=body(r, 10, 11)).json()
    assert client.post(f"/api/bookings/{far['id']}/check-in").status_code == 422
    now = dt.datetime.now()
    soon = _insert(r, now + dt.timedelta(minutes=5), now + dt.timedelta(minutes=45))
    assert client.post(f"/api/bookings/{soon}/check-in").status_code == 200


def test_unclaimed_booking_is_released_but_checked_in_one_stays(client, monkeypatch):
    monkeypatch.setattr("app.main.send_mail", lambda *a: None)
    r, now = room(client), dt.datetime.now()
    _insert(r, now - dt.timedelta(minutes=15), now + dt.timedelta(minutes=30))
    release_unclaimed()
    assert client.get("/api/bookings", params={"room_id": r["id"]}).json() == []
    kept = _insert(room(client, "Kalam"), now - dt.timedelta(minutes=15), now + dt.timedelta(minutes=30))
    with engine.begin() as c:
        c.execute(text("update bookings set checked_in = true where id = :i"), {"i": kept})
    release_unclaimed()
    assert len(client.get("/api/bookings").json()) == 1


def test_favorites_and_search(client):
    r = room(client)
    assert client.post(f"/api/rooms/{r['id']}/favorite").json()["is_favorite"] is True
    first = client.get("/api/rooms").json()[0]
    assert first["id"] == r["id"] and first["is_favorite"]
    assert [x["name"] for x in client.get("/api/rooms", params={"search": "kalam"}).json()] == ["Kalam"]
    assert client.post(f"/api/rooms/{r['id']}/favorite").json()["is_favorite"] is False


def test_waitlist_notifies_when_slot_frees(client):
    r = room(client)
    b = client.post("/api/bookings", json=body(r, 10, 11)).json()
    emp = TestClient(app)
    emp.headers["Authorization"] = f"Bearer {make_token(_user('ravi@example.com'))}"
    assert emp.post("/api/waitlist", json={"room_id": r["id"], "start_time": b["start_time"], "end_time": b["end_time"]}).status_code == 201
    assert emp.get("/api/notifications").json()["unread"] == 0
    assert client.delete(f"/api/bookings/{b['id']}").status_code == 204
    n = emp.get("/api/notifications").json()
    assert n["unread"] == 1 and "now free" in n["items"][0]["message"]
    assert emp.post("/api/notifications/read-all").status_code == 200
    assert emp.get("/api/notifications").json()["unread"] == 0


def _as(uid):
    c = TestClient(app)
    c.headers["Authorization"] = f"Bearer {make_token(uid)}"
    return c


def test_large_room_booking_needs_admin_approval(client):
    with engine.begin() as c:
        c.execute(text("update rooms set needs_approval = true where name = 'Kalam'"))
    k = room(client, "Kalam")
    emp = _as(_user("ravi@example.com"))
    b = emp.post("/api/bookings", json=body(k, 10, 11)).json()
    assert b["status"] == "pending"
    assert emp.post(f"/api/bookings/{b['id']}/decision", json={"approve": True}).status_code == 403
    assert client.post(f"/api/bookings/{b['id']}/decision", json={"approve": True}).status_code == 200
    assert client.get("/api/bookings", params={"room_id": k["id"]}).json()[0]["status"] == "confirmed"
    assert any("Approved" in n["message"] for n in emp.get("/api/notifications").json()["items"])


def test_equipment_request_needs_approval_and_reject_frees_slot(client):
    emp, r = _as(_user("ravi@example.com")), room(client)
    b = emp.post("/api/bookings", json=body(r, 10, 11, equipment=["Catering"])).json()
    assert b["status"] == "pending"
    assert client.post(f"/api/bookings/{b['id']}/decision", json={"approve": False}).status_code == 200
    assert client.post("/api/bookings", json=body(r, 10, 11)).status_code == 201


def test_agenda_and_invited_colleague_sees_booking(client):
    ravi = _user("ravi@example.com")
    b = client.post("/api/bookings", json=body(room(client), 10, 11, agenda="Plan Q1", invitees=[ravi])).json()
    assert b["agenda"] == "Plan Q1" and b["status"] == "confirmed"
    emp = _as(ravi)
    mine = emp.get("/api/bookings", params={"mine": "true"}).json()
    assert [x["id"] for x in mine] == [b["id"]] and mine[0]["invitee_names"] == "Ravi"
    assert any("invited you" in n["message"] for n in emp.get("/api/notifications").json()["items"])


def test_send_code_reports_smtp_failure(client, monkeypatch):
    monkeypatch.setattr("app.main.send_mail", lambda to, subject, body: False)
    assert client.post("/api/email/send-code", json={"email": "x@example.com"}).status_code == 502
    monkeypatch.setattr("app.main.send_mail", lambda to, subject, body: None)
    assert client.post("/api/email/send-code", json={"email": "x@example.com"}).status_code == 200


def test_recommend_picks_smallest_room_with_all_amenities(client):
    t = {"start_time": (DAY + dt.timedelta(hours=10)).isoformat(), "end_time": (DAY + dt.timedelta(hours=11)).isoformat()}
    res = client.get("/api/rooms/recommend", params={"attendees": 8, "amenities": "Projector,Whiteboard", **t}).json()
    assert res["best"]["name"] == "Dhruva" and res["best"]["missing"] == []
    res = client.get("/api/rooms/recommend", params={"attendees": 8, "amenities": "video conferencing", **t}).json()
    assert res["best"]["name"] == "Raman"          # exact fit beats the bigger rooms
    client.post("/api/bookings", json=body(room(client, "Dhruva"), 10, 11))
    res = client.get("/api/rooms/recommend", params={"attendees": 8, "amenities": "Projector,Whiteboard", **t}).json()
    assert res["best"] is None and res["partial"] and res["partial"][0]["missing"]


def test_recommend_validates_input(client):
    t = {"start_time": (DAY + dt.timedelta(hours=11)).isoformat(), "end_time": (DAY + dt.timedelta(hours=10)).isoformat()}
    assert client.get("/api/rooms/recommend", params={"attendees": 4, **t}).status_code == 422


def test_unavailable_room_cannot_be_booked_or_recommended(client):
    r = room(client, "Aryabhata")
    t = {"start_time": (DAY + dt.timedelta(hours=10)).isoformat(), "end_time": (DAY + dt.timedelta(hours=11)).isoformat()}
    with engine.begin() as c:
        c.execute(text("update rooms set unavailable = true where name = 'Aryabhata'"))
    try:
        assert client.post("/api/bookings", json=body(r, 10, 11)).status_code == 422
        assert client.get("/api/rooms/recommend", params={"attendees": 2, **t}).json()["best"]["name"] != "Aryabhata"
        assert client.get("/api/dashboard").json()["available"] <= 5
    finally:
        with engine.begin() as c:
            c.execute(text("update rooms set unavailable = false where name = 'Aryabhata'"))


def test_release_is_logged_and_grace_period_is_exposed(client, monkeypatch):
    monkeypatch.setattr("app.main.send_mail", lambda *a: None)
    now = dt.datetime.now()
    _insert(room(client), now - dt.timedelta(minutes=15), now + dt.timedelta(minutes=30))
    release_unclaimed()
    release_unclaimed()          # a second run must find nothing and change nothing
    log = [a for a in client.get("/api/activity").json() if a["action"] == "booking.release"]
    assert len(log) == 1
    assert client.get("/api/config").json()["grace_minutes"] == 10

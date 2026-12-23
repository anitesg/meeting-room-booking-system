import datetime as dt

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app, engine

DAY = (dt.datetime.now() + dt.timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)


@pytest.fixture()
def client():
    with TestClient(app) as c:
        with engine.begin() as conn:
            conn.execute(text("delete from bookings"))
            conn.execute(text("insert into email_verifications (email, verified_until) values ('asha@example.com', :u) "
                              "on conflict (email) do update set verified_until = :u"), {"u": dt.datetime.now() + dt.timedelta(hours=1)})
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


def test_email_is_required(client):
    assert client.post("/api/bookings", json=body(room(client), 10, 11, employee_email="")).status_code == 422


def test_email_must_be_verified_with_code_then_confirmation_sent(client, monkeypatch):
    sent = []
    monkeypatch.setattr("app.main.send_mail", lambda to, subject, body: sent.append((to, subject, body)))
    b = body(room(client), 10, 11, employee_email="new@example.com")
    assert client.post("/api/bookings", json=b).status_code == 403
    assert client.post("/api/email/send-code", json={"email": "new@example.com"}).status_code == 200
    code = sent[0][2].split("code is ")[1][:6]
    wrong = "000000" if code != "000000" else "111111"
    assert client.post("/api/email/verify", json={"email": "new@example.com", "code": wrong}).status_code == 400
    assert client.post("/api/email/verify", json={"email": "new@example.com", "code": code}).status_code == 200
    assert client.post("/api/bookings", json=b).status_code == 201
    assert sent[-1][0] == "new@example.com" and sent[-1][1].startswith("Booking confirmed")

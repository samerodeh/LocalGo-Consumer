"""FastAPI delegates delivery transitions to the database's guarded RPCs."""

import asyncio
import base64
import json

import pytest
from fastapi import HTTPException

from app import config
from app.routers import orders as orders_router
from app.routers.orders import StatusBody, accept_order, update_status

ORDER = "e0e1c0de-0000-4000-8000-000000000001"
DRIVER = "d0000000-0000-4000-8000-000000000001"


def bearer():
    payload = base64.urlsafe_b64encode(json.dumps({"sub": DRIVER}).encode()).rstrip(b"=")
    return f"Bearer eyJhbGciOiJIUzI1NiJ9.{payload.decode()}.sig"


async def fake_driver(authorization):
    """Stands in for the Auth + approved_drivers lookup, which has its own
    tests in test_driver_authorization.py."""
    if not authorization:
        raise HTTPException(401, "A signed-in driver token is required")
    return authorization.split(" ", 1)[1], DRIVER


class Response:
    def __init__(self, value, status=200):
        self.status_code = status
        self.value = value
        self.text = ""

    def json(self):
        return self.value


class Database:
    def __init__(self, value):
        self.value = value
        self.calls = []

    async def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return Response(self.value)


def setup(monkeypatch, value=None):
    monkeypatch.setattr(config, "SUPABASE_CONFIGURED", True)
    db = Database(value if value is not None else {"ok": True, "changed": True,
                                                "updatedAt": "2026-12-04T00:00:00Z"})
    monkeypatch.setattr(orders_router, "client", db)
    monkeypatch.setattr(orders_router, "_require_driver", fake_driver)
    notifications = []
    emails = []

    async def notify(body):
        notifications.append(body.kind)

    async def mail(order_id, status):
        emails.append((order_id, status))

    monkeypatch.setattr(orders_router, "send_notification", notify)
    monkeypatch.setattr(orders_router, "_email_progress", mail)
    return db, notifications, emails


def test_accept_uses_atomic_claim_rpc(monkeypatch):
    db, notifications, _ = setup(monkeypatch, {"ok": True, "acceptedAt": "now"})
    result = asyncio.run(accept_order(ORDER, authorization=bearer()))
    assert result["ok"] is True
    assert db.calls[0][0].endswith("/rpc/driver_accept_offer")
    assert db.calls[0][1]["json"] == {"p_order_id": ORDER}
    assert notifications == ["order_accepted"]


def test_unavailable_claim_does_not_notify(monkeypatch):
    db, notifications, _ = setup(monkeypatch, {})
    with pytest.raises(Exception) as error:
        asyncio.run(accept_order(ORDER, authorization=bearer()))
    assert error.value.status_code == 409
    assert notifications == []
    assert len(db.calls) == 1


@pytest.mark.parametrize("status,kind", [
    ("picked_up", "order_picked_up"), ("nearby", "order_nearby"),
    ("arrived", "order_arrived"), ("delivered", "order_delivered"),
])
def test_milestone_uses_guarded_rpc_and_notifies_once(monkeypatch, status, kind):
    db, notifications, emails = setup(monkeypatch)
    result = asyncio.run(update_status(ORDER, StatusBody(status=status), authorization=bearer()))
    assert result["ok"] is True
    assert db.calls[0][0].endswith("/rpc/driver_update_status")
    assert db.calls[0][1]["json"]["p_status"] == status
    assert notifications == [kind]
    assert emails == ([(ORDER, status)] if status in ("picked_up", "nearby", "delivered") else [])


def test_pickup_passes_photo_and_item_confirmation(monkeypatch):
    db, _, _ = setup(monkeypatch)
    asyncio.run(update_status(ORDER, StatusBody(status="picked_up", photo_url="photo", verified_items=[0, 1]), authorization=bearer()))
    assert db.calls[0][1]["json"] == {"p_order_id": ORDER, "p_status": "picked_up",
                                      "p_photo_url": "photo", "p_verified_items": [0, 1]}


def test_retry_does_not_repeat_notifications(monkeypatch):
    _, notifications, emails = setup(monkeypatch, {"ok": True, "changed": False, "updatedAt": "now"})
    asyncio.run(update_status(ORDER, StatusBody(status="delivered"), authorization=bearer()))
    assert notifications == []
    assert emails == []


def test_decline_is_private(monkeypatch):
    db, notifications, emails = setup(monkeypatch, {"ok": True})
    asyncio.run(update_status(ORDER, StatusBody(status="declined"), authorization=bearer()))
    assert db.calls[0][0].endswith("/rpc/driver_decline_offer")
    assert notifications == [] and emails == []


def test_status_requires_driver_token(monkeypatch):
    db, _, _ = setup(monkeypatch)
    with pytest.raises(Exception) as error:
        asyncio.run(update_status(ORDER, StatusBody(status="picked_up"), authorization=None))
    assert error.value.status_code == 401
    assert db.calls == []

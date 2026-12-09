"""A caller cannot forge progress or chat push notifications."""

import asyncio
from uuid import UUID

import pytest
from fastapi import HTTPException

from app import config
from app.auth import CustomerSession
from app.routers import notify as notify_router
from app.routers.notify import NotifyBody, notify


USER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
ORDER = "33333333-3333-4333-8333-333333333333"


class Response:
    status_code = 200

    def __init__(self, rows):
        self.rows = rows

    def json(self):
        return self.rows


def session():
    return CustomerSession(user_id=UUID(USER), bearer="verified")


def test_public_route_rejects_progress_and_sender_spoof(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    for body in (
        NotifyBody(orderId=ORDER, kind="order_delivered"),
        NotifyBody(orderId=ORDER, kind="new_message", senderId=OTHER),
    ):
        with pytest.raises(HTTPException) as error:
            asyncio.run(notify(body, session()))
        assert error.value.status_code == 403


def test_chat_preview_comes_from_saved_message(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    monkeypatch.setattr(notify_router, "rate_limited", lambda _: False)
    calls = []

    class Database:
        async def get(self, url, **kwargs):
            calls.append((url, kwargs))
            if url.endswith("/orders"):
                return Response([{"customer_id": USER, "accepted_by": OTHER}])
            return Response([{"body": "Saved chat text"}])

    sent = []

    async def fake_send(body):
        sent.append(body)
        return {"sent": 1}

    monkeypatch.setattr(notify_router, "client", Database())
    monkeypatch.setattr(notify_router, "send_notification", fake_send)
    result = asyncio.run(notify(NotifyBody(
        orderId=ORDER, kind="new_message", senderId=USER,
        preview="Forged preview",
    ), session()))
    assert result == {"sent": 1}
    assert sent[0].preview == "Saved chat text"
    assert calls[1][1]["params"]["sender_id"] == f"eq.{USER}"


def test_chat_rejects_non_participant(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    monkeypatch.setattr(notify_router, "rate_limited", lambda _: False)

    class Database:
        async def get(self, _url, **_kwargs):
            return Response([{"customer_id": OTHER, "accepted_by": OTHER}])

    monkeypatch.setattr(notify_router, "client", Database())
    with pytest.raises(HTTPException) as error:
        asyncio.run(notify(NotifyBody(
            orderId=ORDER, kind="new_message", senderId=USER,
        ), session()))
    assert error.value.status_code == 403


def test_internal_support_push_targets_only_case_owner(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    calls = []

    class Database:
        async def get(self, _url, **kwargs):
            calls.append(kwargs["params"])
            return Response([{"token": "ExponentPushToken[test]"}])

        async def post(self, _url, **kwargs):
            calls.append(kwargs["json"])
            return Response([])

    monkeypatch.setattr(notify_router, "client", Database())
    sent = asyncio.run(notify_router.send_user_push(
        USER, "Support update", "See your case in LocalGO",
        {"kind": "support_update", "supportCaseId": ORDER},
    ))
    assert sent == 1
    assert calls[0]["user_id"] == f"eq.{USER}"
    assert calls[1][0]["data"]["supportCaseId"] == ORDER

"""Commercial values stay admin-only and draft."""

import asyncio
from uuid import UUID

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app import config
from app.auth import CustomerSession
from app.routers import commercial

OWNER = "11111111-1111-4111-8111-111111111111"


class Response:
    status_code = 200

    def __init__(self, rows):
        self.rows = rows

    def json(self):
        return self.rows


class Database:
    def __init__(self):
        self.writes = []

    async def get(self, _url, **_kwargs):
        return Response([{"publication_status": "draft", "points_per_cad": 0}])

    async def patch(self, _url, **kwargs):
        self.writes.append(kwargs["json"])
        return Response([{"publication_status": "draft", **kwargs["json"]}])


def admin():
    return CustomerSession(UUID(OWNER), "verified", {"localgo_role": "admin"})


def settings():
    return commercial.DraftSettings(points_per_cad=1, point_value_cents=1,
        referral_inviter_points=100, referral_invitee_points=50,
        plus_monthly_cents=999, plus_delivery_discount_cents=500)


def test_customer_or_support_role_cannot_read_admin_settings():
    for role in (None, "support"):
        session = CustomerSession(UUID(OWNER), "verified",
                                  {"localgo_role": role} if role else {})
        with pytest.raises(HTTPException) as error:
            commercial.require_admin(session)
        assert error.value.status_code == 403


def test_admin_can_save_only_draft_values(monkeypatch):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    db = Database()
    monkeypatch.setattr(commercial, "client", db)
    result = asyncio.run(commercial.put_settings(settings(), admin()))
    assert result["publication_status"] == "draft"
    assert db.writes[0]["updated_by"] == OWNER
    assert "publication_status" not in db.writes[0]


def test_publication_flag_and_negative_price_are_rejected():
    with pytest.raises(ValidationError):
        commercial.DraftSettings(**settings().model_dump(), publication_status="published")
    with pytest.raises(ValidationError):
        commercial.DraftSettings(**{**settings().model_dump(), "plus_monthly_cents": -1})

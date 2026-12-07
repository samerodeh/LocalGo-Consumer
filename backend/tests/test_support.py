"""Customers can only link and read their own support cases."""

import asyncio
from uuid import UUID

import pytest
from fastapi import HTTPException

from app import config
from app.auth import CustomerSession
from app.routers import support

OWNER = "11111111-1111-4111-8111-111111111111"
ORDER = "33333333-3333-4333-8333-333333333333"


class Response:
    def __init__(self, rows):
        self.status_code = 200
        self.rows = rows

    def json(self):
        return self.rows


class Database:
    def __init__(self, owned):
        self.owned = owned
        self.writes = []
        self.reads = []

    async def get(self, url, **kwargs):
        self.reads.append(kwargs["params"])
        if url.endswith("/orders"):
            return Response([{"id": ORDER}] if self.owned else [])
        return Response([])

    async def post(self, _url, **kwargs):
        self.writes.append(kwargs["json"])
        return Response([{"id": "case", **kwargs["json"], "status": "open"}])


def setup(monkeypatch, owned=True):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    db = Database(owned)
    monkeypatch.setattr(support, "client", db)
    return db


def customer():
    return CustomerSession(user_id=UUID(OWNER), bearer="verified")


def test_foreign_order_cannot_be_linked(monkeypatch):
    db = setup(monkeypatch, owned=False)
    body = support.CaseInput(order_id=UUID(ORDER), category="delivery",
                             message="Driver did not arrive")
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.create_case(body, customer()))
    assert error.value.status_code == 404
    assert db.writes == []


def test_case_is_scoped_to_verified_customer(monkeypatch):
    db = setup(monkeypatch)
    body = support.CaseInput(order_id=UUID(ORDER), category="missing_item",
                             message="  The meal was missing a drink  ")
    result = asyncio.run(support.create_case(body, customer()))
    assert result["customer_id"] == OWNER
    assert db.writes[0]["order_id"] == ORDER
    assert db.writes[0]["message"] == "The meal was missing a drink"
    assert db.reads[0]["customer_id"] == f"eq.{OWNER}"


def test_list_filters_by_customer_id(monkeypatch):
    db = setup(monkeypatch)
    asyncio.run(support.list_cases(customer()))
    assert db.reads[0]["customer_id"] == f"eq.{OWNER}"
    assert "customer_id" not in db.reads[0]["select"]


def test_blank_case_is_rejected():
    with pytest.raises(ValueError):
        support.CaseInput(category="other", message="           ")

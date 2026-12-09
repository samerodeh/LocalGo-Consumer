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
    def __init__(self, owned, driver=True):
        self.owned = owned
        self.driver = driver
        self.writes = []
        self.reads = []

    async def get(self, url, **kwargs):
        self.reads.append(kwargs["params"])
        if url.endswith("/drivers"):
            return Response([{"id": OWNER}] if self.driver else [])
        if url.endswith("/orders"):
            if kwargs["params"].get("delivery_status"):
                return Response([])
            return Response([{"id": ORDER, "order_total": "25.49"}] if self.owned else [])
        return Response([])

    async def post(self, _url, **kwargs):
        self.writes.append(kwargs["json"])
        if _url.endswith("/rpc/localgo_support_transition"):
            return Response([{"id": "case", "status": kwargs["json"]["p_status"]}])
        return Response([{"id": "case", **kwargs["json"], "status": "open"}])


def setup(monkeypatch, owned=True, driver=True):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    db = Database(owned, driver)
    monkeypatch.setattr(support, "client", db)
    return db


def customer():
    return CustomerSession(user_id=UUID(OWNER), bearer="verified")


def staff():
    return CustomerSession(user_id=UUID(OWNER), bearer="verified",
                           app_metadata={"localgo_role": "support"})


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


def test_user_metadata_cannot_grant_staff_access():
    with pytest.raises(HTTPException) as error:
        support.require_staff(customer())
    assert error.value.status_code == 403


def test_staff_transition_records_verified_actor(monkeypatch):
    db = setup(monkeypatch)
    result = asyncio.run(support.staff_transition(
        UUID(ORDER), support.TransitionInput(status="in_review", note="Investigating"), staff()))
    assert result["status"] == "in_review"
    assert db.writes[0] == {"p_case_id": ORDER, "p_actor_id": OWNER,
                            "p_status": "in_review", "p_note": "Investigating"}


def test_resolved_customer_case_pushes_only_database_owner(monkeypatch):
    setup(monkeypatch)
    delivered = []

    class Database:
        async def post(self, _url, **_kwargs):
            return Response([{"id": ORDER, "status": "resolved", "customer_id": OWNER,
                              "requester_type": "customer"}])

    async def push(user_id, title, body, data):
        delivered.append((user_id, title, body, data))
        return 1

    monkeypatch.setattr(support, "client", Database())
    monkeypatch.setattr(support, "send_user_push", push)
    asyncio.run(support.staff_transition(
        UUID(ORDER), support.TransitionInput(status="resolved",
            note="We reviewed your case and resolved it."), staff()))
    assert delivered[0][0] == OWNER
    assert delivered[0][3] == {"kind": "support_update", "supportCaseId": ORDER}
    assert "resolved" in delivered[0][1].lower()


def test_staff_list_can_filter_status(monkeypatch):
    db = setup(monkeypatch)
    asyncio.run(support.staff_cases(staff(), "open"))
    assert db.reads[0]["status"] == "eq.open"


def test_driver_support_requires_verified_driver_profile(monkeypatch):
    db = setup(monkeypatch, driver=False)
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.require_driver(customer()))
    assert error.value.status_code == 403
    assert db.writes == []


def test_driver_cannot_link_another_delivery(monkeypatch):
    db = setup(monkeypatch, owned=False)
    body = support.CaseInput(order_id=UUID(ORDER), category="delivery",
                             message="Pickup address is incorrect")
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.create_driver_case(body, customer()))
    assert error.value.status_code == 404
    assert db.writes == []


def test_driver_case_is_marked_and_scoped(monkeypatch):
    db = setup(monkeypatch)
    body = support.CaseInput(order_id=UUID(ORDER), category="delivery",
                             message="Pickup address is incorrect")
    asyncio.run(support.create_driver_case(body, customer()))
    assert db.reads[0]["accepted_by"] == f"eq.{OWNER}"
    assert db.writes[0]["requester_type"] == "driver"
    asyncio.run(support.driver_cases(customer()))
    assert db.reads[-1]["requester_type"] == "eq.driver"


def test_staff_paid_amount_uses_order_record(monkeypatch):
    setup(monkeypatch)
    enriched = asyncio.run(support._with_paid_order_amounts([{"id": "case", "order_id": ORDER}]))
    assert enriched[0]["refundable_amount_cents"] == 2549


def test_stalled_queue_filters_paid_unclaimed_and_accepted_orders(monkeypatch):
    db = setup(monkeypatch)
    result = asyncio.run(support.stalled_deliveries(staff()))
    assert "deliveries" in result
    unclaimed, accepted = db.reads
    assert unclaimed["payment_intent_id"] == "not.is.null"
    assert unclaimed["delivery_status"] == "eq.available"
    assert unclaimed["accepted_by"] == "is.null"
    assert unclaimed["created_at"].startswith("lte.")
    assert accepted["delivery_status"] == "eq.accepted"
    assert accepted["accepted_at"].startswith("lte.")
    assert accepted["limit"] == "100"

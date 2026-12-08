"""Refund amount and payment identity come from the paid order, never the client."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import UUID

import pytest
from fastapi import HTTPException

from app import config
from app.auth import CustomerSession
from app.routers import support

CASE = "11111111-1111-4111-8111-111111111111"
ORDER = "22222222-2222-4222-8222-222222222222"
REFUND = "33333333-3333-4333-8333-333333333333"
ADMIN = "44444444-4444-4444-8444-444444444444"


class Response:
    status_code = 200

    def __init__(self, rows):
        self.rows = rows

    def json(self):
        return self.rows


class Database:
    def __init__(self, refund):
        self.refund = refund
        self.writes = []

    async def post(self, url, **kwargs):
        self.writes.append((url, kwargs["json"]))
        if url.endswith("/localgo_support_refund_claim"):
            return Response([self.refund])
        return Response([{**self.refund, "status": kwargs["json"]["p_status"]}])


def setup(monkeypatch, **changes):
    refund = {"id": REFUND, "case_id": CASE, "order_id": ORDER,
              "payment_intent_id": "pi_paid", "amount_cents": 2549,
              "status": "pending", "stripe_refund_id": None,
              "created_at": datetime.now(timezone.utc).isoformat(), **changes}
    db = Database(refund)
    monkeypatch.setattr(support, "client", db)
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "stub")
    monkeypatch.setattr(config, "STRIPE_CONFIGURED", True)
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "sk_test_stub")
    monkeypatch.setattr(support.stripe.Refund, "list", lambda **_kwargs:
                        SimpleNamespace(auto_paging_iter=lambda: iter([])))
    return db


def admin():
    return CustomerSession(user_id=UUID(ADMIN), bearer="verified",
                           app_metadata={"localgo_role": "admin"})


def test_refund_rejects_support_staff():
    staff = CustomerSession(user_id=UUID(ADMIN), bearer="verified",
                            app_metadata={"localgo_role": "support"})
    with pytest.raises(HTTPException) as error:
        support.require_admin(staff)
    assert error.value.status_code == 403


def test_refund_uses_reserved_paid_amount_and_stable_key(monkeypatch):
    db = setup(monkeypatch)
    monkeypatch.setattr(support.stripe.PaymentIntent, "retrieve", lambda _id:
                        SimpleNamespace(id="pi_paid", status="succeeded", amount=2549, currency="cad"))
    calls = []

    def create(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(id="re_success", status="succeeded")

    monkeypatch.setattr(support.stripe.Refund, "create", create)
    result = asyncio.run(support.refund_case(UUID(CASE), admin()))
    assert result == {"status": "succeeded", "amount_cents": 2549}
    assert calls[0]["amount"] == 2549
    assert calls[0]["payment_intent"] == "pi_paid"
    assert calls[0]["idempotency_key"] == f"localgo-support-refund-{ORDER}"
    assert db.writes[-1][1]["p_stripe_refund_id"] == "re_success"


def test_existing_pending_refund_retrieves_instead_of_creating(monkeypatch):
    setup(monkeypatch, stripe_refund_id="re_existing")
    monkeypatch.setattr(support.stripe.Refund, "retrieve", lambda _id:
                        SimpleNamespace(id="re_existing", status="pending", amount=2549,
                                        payment_intent="pi_paid"))
    monkeypatch.setattr(support.stripe.Refund, "create", lambda **_kwargs:
                        pytest.fail("duplicate refund"))
    result = asyncio.run(support.refund_case(UUID(CASE), admin()))
    assert result["status"] == "pending"


def test_old_unrecorded_claim_requires_manual_reconciliation(monkeypatch):
    setup(monkeypatch, created_at="2020-01-01T00:00:00+00:00")
    monkeypatch.setattr(support.stripe.PaymentIntent, "retrieve", lambda _id:
                        SimpleNamespace(id="pi_paid", status="succeeded", amount=2549, currency="cad"))
    monkeypatch.setattr(support.stripe.Refund, "create", lambda **_kwargs:
                        pytest.fail("unsafe retry"))
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.refund_case(UUID(CASE), admin()))
    assert error.value.status_code == 409


def test_lost_database_ack_reconciles_existing_stripe_refund(monkeypatch):
    db = setup(monkeypatch, created_at="2020-01-01T00:00:00+00:00")
    monkeypatch.setattr(support.stripe.PaymentIntent, "retrieve", lambda _id:
                        SimpleNamespace(id="pi_paid", status="succeeded", amount=2549, currency="cad"))
    existing = SimpleNamespace(id="re_recovered", amount=2549, status="succeeded",
                               metadata={"localgo_case_id": CASE, "localgo_order_id": ORDER})
    monkeypatch.setattr(support.stripe.Refund, "list", lambda **_kwargs:
                        SimpleNamespace(auto_paging_iter=lambda: iter([existing])))
    monkeypatch.setattr(support.stripe.Refund, "create", lambda **_kwargs:
                        pytest.fail("duplicate refund"))
    assert asyncio.run(support.refund_case(UUID(CASE), admin()))["status"] == "succeeded"
    assert db.writes[-1][1]["p_stripe_refund_id"] == "re_recovered"


def test_other_stripe_refund_requires_manual_review(monkeypatch):
    setup(monkeypatch)
    monkeypatch.setattr(support.stripe.PaymentIntent, "retrieve", lambda _id:
                        SimpleNamespace(id="pi_paid", status="succeeded", amount=2549, currency="cad"))
    existing = SimpleNamespace(id="re_other", amount=100, status="succeeded", metadata={})
    monkeypatch.setattr(support.stripe.Refund, "list", lambda **_kwargs:
                        SimpleNamespace(auto_paging_iter=lambda: iter([existing])))
    monkeypatch.setattr(support.stripe.Refund, "create", lambda **_kwargs:
                        pytest.fail("another refund exists"))
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.refund_case(UUID(CASE), admin()))
    assert error.value.status_code == 409


def test_payment_amount_mismatch_never_refunds(monkeypatch):
    setup(monkeypatch)
    monkeypatch.setattr(support.stripe.PaymentIntent, "retrieve", lambda _id:
                        SimpleNamespace(id="pi_paid", status="succeeded", amount=100, currency="cad"))
    monkeypatch.setattr(support.stripe.Refund, "create", lambda **_kwargs:
                        pytest.fail("wrong amount"))
    with pytest.raises(HTTPException) as error:
        asyncio.run(support.refund_case(UUID(CASE), admin()))
    assert error.value.status_code == 409

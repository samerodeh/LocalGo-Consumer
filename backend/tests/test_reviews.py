"""Reviews require a delivered order owned by the verified customer."""

import asyncio
from uuid import UUID

import pytest
from fastapi import HTTPException

from app import config
from app.auth import CustomerSession
from app.routers import reviews

ORDER = "33333333-3333-4333-8333-333333333333"
OWNER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"


class Response:
    def __init__(self, rows, status=200):
        self.rows = rows
        self.status_code = status

    def json(self):
        return self.rows


class Database:
    def __init__(self, order, post_status=201):
        self.order = order
        self.post_status = post_status
        self.writes = []

    async def get(self, url, **kwargs):
        if url.endswith("/orders"):
            return Response([self.order] if self.order else [])
        if url.endswith("/localgo_review_stats"):
            return Response([{"review_count": 1, "average_rating": "5.0"}])
        return Response([{"rating": 5, "comment": "Great", "created_at": "now"}])

    async def post(self, _url, **kwargs):
        self.writes.append(kwargs["json"])
        if _url.endswith("/rpc/localgo_moderate_review"):
            return Response([{"order_id": ORDER, "status": kwargs["json"]["p_status"]}])
        return Response([], self.post_status)


def setup(monkeypatch, order, post_status=201):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    db = Database(order, post_status)
    monkeypatch.setattr(reviews, "client", db)
    return db


def customer():
    return CustomerSession(user_id=UUID(OWNER), bearer="verified")


def review():
    return reviews.ReviewInput(order_id=UUID(ORDER), rating=5, comment="  Great  ")


@pytest.mark.parametrize("order,status", [
    (None, 404),
    ({"customer_id": OTHER, "merchant_id": "al-taib", "delivery_status": "delivered"}, 404),
    ({"customer_id": OWNER, "merchant_id": "al-taib", "delivery_status": "picked_up"}, 409),
    ({"customer_id": OWNER, "merchant_id": None, "delivery_status": "delivered"}, 409),
])
def test_unreviewable_order_never_writes(monkeypatch, order, status):
    db = setup(monkeypatch, order)
    with pytest.raises(HTTPException) as error:
        asyncio.run(reviews.create_review(review(), customer()))
    assert error.value.status_code == status
    assert db.writes == []


def test_delivered_order_writes_server_owned_merchant_and_customer(monkeypatch):
    db = setup(monkeypatch, {"customer_id": OWNER, "merchant_id": "al-taib",
                             "delivery_status": "delivered"})
    result = asyncio.run(reviews.create_review(review(), customer()))
    assert result["merchant_id"] == "al-taib"
    assert db.writes == [{"order_id": ORDER, "customer_id": OWNER,
                          "merchant_id": "al-taib", "rating": 5, "comment": "Great"}]


def test_duplicate_review_is_rejected(monkeypatch):
    setup(monkeypatch, {"customer_id": OWNER, "merchant_id": "al-taib",
                        "delivery_status": "delivered"}, post_status=409)
    with pytest.raises(HTTPException) as error:
        asyncio.run(reviews.create_review(review(), customer()))
    assert error.value.status_code == 409


def test_public_result_has_no_customer_id(monkeypatch):
    setup(monkeypatch, None)
    result = asyncio.run(reviews.merchant_reviews("al-taib"))
    assert result["average_rating"] == 5.0
    assert result["review_count"] == 1
    assert "customer_id" not in result["reviews"][0]


def test_only_owner_can_read_review(monkeypatch):
    setup(monkeypatch, {"customer_id": OTHER, "merchant_id": "al-taib",
                        "delivery_status": "delivered"})
    with pytest.raises(HTTPException) as error:
        asyncio.run(reviews.own_review(UUID(ORDER), customer()))
    assert error.value.status_code == 404


def test_delivered_order_can_read_own_review(monkeypatch):
    setup(monkeypatch, {"customer_id": OWNER, "merchant_id": "al-taib",
                        "delivery_status": "delivered"})
    result = asyncio.run(reviews.own_review(UUID(ORDER), customer()))
    assert result["eligible"] is True
    assert result["review"]["rating"] == 5


def test_public_summaries_have_aggregate_only(monkeypatch):
    setup(monkeypatch, None)
    result = asyncio.run(reviews.review_summaries())
    assert result["merchants"] == [{"review_count": 1, "average_rating": "5.0"}]


def test_admin_moderation_records_verified_actor_and_reason(monkeypatch):
    db = setup(monkeypatch, None)
    admin = CustomerSession(user_id=UUID(OWNER), bearer="verified",
                            app_metadata={"localgo_role": "admin"})
    result = asyncio.run(reviews.moderate_review(
        UUID(ORDER), reviews.ModerationInput(status="hidden", reason="  Abusive language  "), admin))
    assert result == {"order_id": ORDER, "status": "hidden"}
    assert db.writes[-1] == {"p_order_id": ORDER, "p_actor_id": OWNER,
                             "p_status": "hidden", "p_reason": "Abusive language"}

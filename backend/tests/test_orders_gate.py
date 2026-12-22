"""The money gate on POST /orders.

An order must not exist without a matching succeeded charge, and one charge
must not be replayable into many orders.
"""

import uuid

import pytest
import stripe
from fastapi import HTTPException

from app import config, pricing
from app.auth import CustomerSession
from app.routers import orders

from conftest import FakeIntent


class Body:
    """Minimal stand-in for PlaceOrderBody — _verify_payment only reads this."""

    def __init__(self, payment_intent_id="pi_stub"):
        self.payment_intent_id = payment_intent_id
        self.items = [orders.OrderItem(id="cheese-pizza-slice", name="Forged display name", quantity=2)]


ORDER_ID = "e0e1c0de-0000-4000-8000-000000000042"
CUSTOMER_ID = "11111111-1111-4111-8111-111111111111"


def paid_intent(**overrides):
    intent = FakeIntent(amount=1600, order_id=ORDER_ID)
    intent.metadata.update({"customer_id": CUSTOMER_ID, "merchant_id": "al-taib",
        "cart_fingerprint": pricing.cart_fingerprint([("cheese-pizza-slice", 2)]),
        "tip_cents": "0", "total_cents": "1600"})
    for key, value in overrides.items():
        if key == "metadata": intent.metadata.update(value)
        else: setattr(intent, key, value)
    return intent


def test_demo_mode_skips_the_gate(monkeypatch):
    # No Stripe configured: returns None so the caller falls back to the body
    # total. This is what keeps offline demo mode working.
    monkeypatch.setattr(config, "STRIPE_CONFIGURED", False)
    assert orders._verify_payment(ORDER_ID, Body()) is None


def test_missing_intent_is_rejected(stripe_on):
    with pytest.raises(HTTPException) as e:
        orders._verify_payment(ORDER_ID, Body(payment_intent_id=None), CUSTOMER_ID)
    assert e.value.status_code == 402


def test_unsucceeded_intent_is_rejected(stripe_on, monkeypatch):
    monkeypatch.setattr(
        stripe.PaymentIntent, "retrieve",
        staticmethod(lambda pid: paid_intent(status="requires_payment_method")),
    )
    with pytest.raises(HTTPException) as e:
        orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID)
    assert e.value.status_code == 402


def test_intent_for_a_different_order_is_rejected(stripe_on, monkeypatch):
    """Replay protection: one succeeded charge must unlock exactly one order."""
    monkeypatch.setattr(
        stripe.PaymentIntent, "retrieve",
        staticmethod(lambda pid: paid_intent(metadata={"order_id": "some-other-order"})),
    )
    with pytest.raises(HTTPException) as e:
        orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID)
    assert e.value.status_code == 402
    assert "different order" in e.value.detail


def test_succeeded_intent_returns_the_charged_amount(stripe_on, monkeypatch):
    monkeypatch.setattr(
        stripe.PaymentIntent, "retrieve",
        staticmethod(lambda pid: paid_intent()),
    )
    # Dollars, taken from Stripe — never from the request body.
    payment = orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID)
    assert payment.amount_dollars == 16.0
    assert payment.items[0].name == pricing.name_for("cheese-pizza-slice")


def test_metadata_may_be_a_stripeobject_not_a_dict(stripe_on, monkeypatch):
    """Regression: the real API returns a StripeObject for `metadata`, which has
    no .get(). A dict-based stub hid that once and it 500'd on the first real
    payment. Anything dict-like but not a dict must still work."""

    class StripeObjectish:
        def __init__(self, data):
            self._data = data

        def __getattr__(self, k):
            # Mimics StripeObject: attribute access works, .get() does not.
            try:
                return self._data[k]
            except KeyError as e:
                raise AttributeError(k) from e

        def to_dict(self):
            return dict(self._data)

    intent = paid_intent()
    intent.metadata = StripeObjectish(intent.metadata)
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda pid: intent))

    assert orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID).amount_dollars == 16.0


def test_stripe_lookup_failure_is_rejected_not_ignored(stripe_on, monkeypatch):
    def boom(pid):
        raise stripe.StripeError("api down")

    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(boom))
    with pytest.raises(HTTPException) as e:
        orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID)
    # Fail closed: an unverifiable payment must never let an order through.
    assert e.value.status_code == 402


def test_paid_intent_cannot_be_claimed_by_another_customer(stripe_on, monkeypatch):
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda _pid: paid_intent()))
    with pytest.raises(HTTPException) as error:
        orders._verify_payment(ORDER_ID, Body(), "22222222-2222-4222-8222-222222222222")
    assert error.value.status_code == 402


def test_paid_cart_cannot_be_relabelled_or_repriced(stripe_on, monkeypatch):
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda _pid: paid_intent()))
    body = Body()
    body.items[0].id = "cheese-pizza"
    with pytest.raises(HTTPException) as error:
        orders._verify_payment(ORDER_ID, body, CUSTOMER_ID)
    assert error.value.status_code == 409


def test_old_intent_without_cart_fingerprint_fails_closed(stripe_on, monkeypatch):
    intent = paid_intent()
    del intent.metadata["cart_fingerprint"]
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda _pid: intent))
    with pytest.raises(HTTPException) as error:
        orders._verify_payment(ORDER_ID, Body(), CUSTOMER_ID)
    assert error.value.status_code == 409


def test_endpoint_rejects_unpaid_order(client, stripe_on, supabase_on, monkeypatch):
    async def customer(_authorization):
        return CustomerSession(uuid.UUID(CUSTOMER_ID), "verified")
    monkeypatch.setattr(orders, "require_customer", customer)
    r = client.post("/orders", headers={"Authorization": "Bearer verified"}, json={
        "id": str(uuid.uuid4()),
        "restaurant_name": "Al Taib",
        "dropoff_address": "2125 Guy St, Montreal",
        "latitude": 45.49, "longitude": -73.58,
        "subtotal": 10, "delivery_fee": 5, "tip": 0, "total": 15,
        "items": [{"name": "Cheese Pizza Slice", "quantity": 2}],
    })
    assert r.status_code == 402


def test_order_publish_fails_closed_without_payments(client, supabase_on):
    r = client.post("/orders", json={
        "restaurant_name": "Al Taib", "dropoff_address": "2125 Guy St, Montreal",
        "latitude": 45.49, "longitude": -73.58,
        "subtotal": 10, "delivery_fee": 5, "tip": 0, "total": 15,
        "items": [{"name": "Cheese Pizza Slice", "quantity": 2}],
    })
    assert r.status_code == 503


def test_paid_order_uses_server_items_and_verified_customer(client, stripe_on, supabase_on, monkeypatch):
    async def customer(_authorization):
        return CustomerSession(uuid.UUID(CUSTOMER_ID), "verified")
    async def no_notification(_body):
        return None
    class Response:
        status_code = 201
    class Database:
        row = None
        request_headers = None
        async def post(self, _url, **kwargs):
            self.row = kwargs["json"]
            self.request_headers = kwargs["headers"]
            return Response()
    db = Database()
    monkeypatch.setattr(orders, "require_customer", customer)
    monkeypatch.setattr(orders, "send_notification", no_notification)
    monkeypatch.setattr(orders, "client", db)
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda _pid: paid_intent()))
    r = client.post("/orders", headers={"Authorization": "Bearer verified"}, json={
        "id": ORDER_ID, "payment_intent_id": "pi_stub",
        "restaurant_name": "Forged restaurant", "customer_id": str(uuid.uuid4()),
        "dropoff_address": "2125 Guy St, Montreal", "latitude": 45.49, "longitude": -73.58,
        "subtotal": 0, "delivery_fee": 0, "tip": 0, "total": 0,
        "items": [{"id": "cheese-pizza-slice", "name": "Forged display name", "quantity": 2}],
    })
    assert r.status_code == 200
    assert db.row["customer_id"] == CUSTOMER_ID
    assert db.row["merchant_id"] == "al-taib"
    assert db.row["restaurant_name"] == "Al Taib"
    assert db.row["order_total"] == 16.0
    assert db.row["items_subtotal_cents"] == 1100
    assert db.row["delivery_fee_cents"] == 500
    assert db.row["tip_cents"] == 0
    assert db.row["receipt_lines"] == [{
        "item_id": "cheese-pizza-slice", "name": pricing.name_for("cheese-pizza-slice"),
        "quantity": 2, "unit_price_cents": 550, "line_total_cents": 1100,
    }]
    assert db.row["items"] == [f"2× {pricing.name_for('cheese-pizza-slice')}"]
    assert db.request_headers["apikey"] == "service_stub"


def test_customer_history_is_scoped_to_verified_user(client, supabase_on, monkeypatch):
    async def customer(_authorization):
        return CustomerSession(uuid.UUID(CUSTOMER_ID), "verified")

    class Response:
        status_code = 200

        def json(self):
            return [{"id": ORDER_ID, "order_number": "#LG-1234"}]

    class Database:
        params = None

        async def get(self, _url, **kwargs):
            self.params = kwargs["params"]
            return Response()

    db = Database()
    monkeypatch.setattr(orders, "require_customer", customer)
    monkeypatch.setattr(orders, "client", db)
    response = client.get("/v1/orders/mine", headers={"Authorization": "Bearer verified"})
    assert response.status_code == 200
    assert response.json()["orders"][0]["id"] == ORDER_ID
    assert db.params["customer_id"] == f"eq.{CUSTOMER_ID}"
    assert db.params["payment_intent_id"] == "not.is.null"


def test_old_zero_distance_is_not_presented_as_a_measured_route():
    row = {"id": ORDER_ID, "order_number": "#LG-1234",
           "restaurant_name": "Al Taib", "restaurant_address": "2125 Guy St",
           "customer_name": "Customer", "dropoff_address": "1455 De Maisonneuve",
           "item_count": 1, "order_total": "10.00", "distance_km": "0",
           "created_at": "2026-12-09T12:00:00Z"}
    assert orders._map_row(row, None)["distanceKm"] is None
    assert orders._map_row({**row, "distance_km": "2.4"}, None)["distanceKm"] == 2.4


@pytest.mark.parametrize("lat, lng, label", [
    (0, 0, "the never-geocoded sentinel"),
    (91, 0, "latitude out of range"),
    (0, 181, "longitude out of range"),
])
def test_delivery_location_gate_runs_before_payment(client, stripe_on, supabase_on, lat, lng, label):
    # 422 (bad location), not 402 (no payment) — location is checked first, so
    # we never charge for an undeliverable order.
    r = client.post("/orders", json={
        "id": str(uuid.uuid4()),
        "restaurant_name": "Al Taib",
        "dropoff_address": "2125 Guy St, Montreal",
        "latitude": lat, "longitude": lng,
        "subtotal": 10, "delivery_fee": 5, "tip": 0, "total": 15,
        "items": [{"name": "Cheese Pizza Slice", "quantity": 2}],
    })
    assert r.status_code == 422, label


def test_paid_order_keeps_delivery_details_and_item_choices(client, stripe_on, supabase_on, monkeypatch):
    """The driver needs the door code, instructions and what goes in the bowl."""
    from unittest.mock import AsyncMock
    from uuid import UUID
    from app.auth import CustomerSession
    monkeypatch.setattr(orders, "require_customer", AsyncMock(
        return_value=CustomerSession(UUID(CUSTOMER_ID), "token")))
    monkeypatch.setattr(stripe.PaymentIntent, "retrieve", staticmethod(lambda _: paid_intent()))
    post = AsyncMock(return_value=type("R", (), {"status_code": 201, "text": ""})())
    monkeypatch.setattr(orders, "client", type("C", (), {"post": post})())
    monkeypatch.setattr(orders, "send_notification", AsyncMock())
    r = client.post("/orders", json={
        "id": ORDER_ID, "payment_intent_id": "pi_stub", "restaurant_name": "Forged",
        "dropoff_address": "1455 De Maisonneuve", "latitude": 45.497, "longitude": -73.578,
        "subtotal": 11, "delivery_fee": 5, "tip": 0, "total": 16,
        "delivery_instructions": " Side door ", "delivery_preference": "Leave at door", "entry_code": "#42",
        "items": [{"id": "cheese-pizza-slice", "name": "x", "quantity": 2, "note": "Greek Salad,\n Soup"}],
    })
    assert r.status_code == 200
    row = post.await_args.kwargs["json"]
    assert row["delivery_instructions"] == "Side door"
    assert row["delivery_preference"] == "Leave at door"
    assert row["entry_code"] == "#42"
    assert (row["dropoff_latitude"], row["dropoff_longitude"]) == (45.497, -73.578)
    assert row["items"] == ["2× Cheese Pizza Slice (Greek Salad, Soup)"]
    assert row["driver_pay_cents"] == 500 and row["driver_tip_cents"] == 0

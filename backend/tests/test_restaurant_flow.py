"""Restaurant tablet rules: isolation, money, time limits and double taps."""
import asyncio
from datetime import timedelta
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import pytest
import stripe
from fastapi import HTTPException

from app import config, restaurant_flow as flow
from app.auth import CustomerSession
from app.routers import restaurant


class Response:
    def __init__(self, body, status_code=200):
        self.body, self.status_code = body, status_code

    def json(self):
        return self.body


class Database:
    """Just enough PostgREST: eq / is filters on one orders table."""

    def __init__(self, *orders, owner="owner"):
        self.orders, self.owner = list(orders), owner

    def _match(self, row, params):
        for key, value in (params or {}).items():
            if key in ("select", "limit", "order"):
                continue
            op, _, wanted = value.partition(".")
            if op == "eq" and str(row.get(key)) != wanted:
                return False
            if op == "is" and row.get(key) is not None:
                return False
            if op == "in" and row.get(key) not in wanted.strip("()").split(","):
                return False
        return True

    async def get(self, url, params=None, headers=None):
        if url.endswith("/localgo_merchants"):
            mine = params.get("owner_id") == f"eq.{self.owner}"
            return Response([{"id": "al-taib"}] if mine else [])
        return Response([dict(row) for row in self.orders if self._match(row, params)])

    async def patch(self, url, params=None, headers=None, json=None):
        hit = [row for row in self.orders if self._match(row, params)]
        for row in hit:
            row.update(json)
        return Response([dict(row) for row in hit])


def order(status="new", age=0, **extra):
    return {"id": str(uuid4()), "order_number": "#LG-1", "restaurant_name": "Al Taib", "merchant_id": "al-taib",
            "customer_id": "cust", "restaurant_status": status,
            "restaurant_status_at": (flow.now() - timedelta(minutes=age)).isoformat(),
            "payment_state": "held", "payment_intent_id": "pi_1", "order_total": 16.0,
            "items_subtotal_cents": 1100, "item_count": 2, "items": ["1× A", "1× B"],
            "receipt_lines": [{"item_id": "a", "name": "A", "quantity": 1, "line_total_cents": 400},
                              {"item_id": "b", "name": "B", "quantity": 1, "line_total_cents": 700}], **extra}


@pytest.fixture
def money(monkeypatch):
    calls = []
    monkeypatch.setattr(config, "STRIPE_CONFIGURED", True)
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    monkeypatch.setattr(stripe.PaymentIntent, "capture",
                        lambda pid, **kw: calls.append(("capture", kw["amount_to_capture"])))
    monkeypatch.setattr(stripe.PaymentIntent, "cancel", lambda pid, **kw: calls.append(("release", pid)))
    monkeypatch.setattr(flow, "send_notification", AsyncMock())
    monkeypatch.setattr(flow, "send_user_push", AsyncMock())
    return calls


def use(monkeypatch, *orders):
    database = Database(*orders)
    monkeypatch.setattr(flow, "client", database)
    monkeypatch.setattr(restaurant, "client", database)
    return database


def test_another_restaurants_account_is_refused(monkeypatch, money):
    row = order()
    use(monkeypatch, row)
    stranger = CustomerSession(UUID(int=7), "t")
    with pytest.raises(HTTPException) as e:
        asyncio.run(restaurant.accept("al-taib", UUID(row["id"]), restaurant.Accept(prep_minutes=10), stranger))
    assert e.value.status_code == 403 and money == []


def test_an_owner_cannot_touch_another_merchants_order(monkeypatch, money):
    row = order(merchant_id="chateau-kabab")
    database = use(monkeypatch, row)
    database.owner = str(UUID(int=1))
    with pytest.raises(HTTPException) as e:
        asyncio.run(restaurant.accept("al-taib", UUID(row["id"]), restaurant.Accept(prep_minutes=10),
                                      CustomerSession(UUID(int=1), "t")))
    assert e.value.status_code == 404 and money == []


def test_accepting_twice_charges_once(monkeypatch, money):
    row = order()
    use(monkeypatch, row)

    async def both():
        return await asyncio.gather(flow.start_preparing(row["id"], "new", 10),
                                    flow.start_preparing(row["id"], "new", 10), return_exceptions=True)

    results = asyncio.run(both())
    assert money == [("capture", 1600)]
    assert sum(isinstance(r, HTTPException) and r.status_code == 409 for r in results) == 1


def test_continuing_without_an_item_charges_the_rest(monkeypatch, money):
    row = order("awaiting_customer", unavailable_item_ids=["a"])
    database = use(monkeypatch, row)
    asyncio.run(flow.start_preparing(row["id"], "awaiting_customer"))
    assert money == [("capture", 1200)]
    saved = database.orders[0]
    assert (saved["order_total"], saved["items"], saved["payment_state"]) == (12.0, ["1× B"], "charged")


@pytest.mark.parametrize("status,age", [("new", 11), ("awaiting_customer", 6)])
def test_silence_cancels_without_charging(monkeypatch, money, status, age):
    database = use(monkeypatch, order(status, age))
    asyncio.run(flow.sweep())
    assert money == [("release", "pi_1")]
    assert database.orders[0]["restaurant_status"] == "cancelled"


def test_localgo_is_alerted_once_after_five_minutes(monkeypatch, money):
    monkeypatch.setattr(config, "ALERT_USER_IDS", ["me"])
    database = use(monkeypatch, order("new", 6))
    asyncio.run(flow.sweep())
    asyncio.run(flow.sweep())
    assert flow.send_user_push.await_count == 1
    assert database.orders[0]["restaurant_status"] == "new" and money == []


def test_a_failed_charge_leaves_the_order_waiting(monkeypatch, money):
    def declined(pid, **kw):
        raise stripe.APIConnectionError("down")

    monkeypatch.setattr(stripe.PaymentIntent, "capture", declined)
    monkeypatch.setattr(flow, "_intent_status", lambda pid: "requires_capture")
    database = use(monkeypatch, order())
    with pytest.raises(HTTPException) as e:
        asyncio.run(flow.start_preparing(database.orders[0]["id"], "new", 10))
    assert e.value.status_code == 502
    assert database.orders[0]["restaurant_status"] == "new"
    flow.send_notification.assert_not_awaited()

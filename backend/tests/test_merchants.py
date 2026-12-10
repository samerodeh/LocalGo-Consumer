"""Merchant publication and owner edits never trust a client owner ID."""

import asyncio
from datetime import datetime, timezone
from uuid import UUID

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app import config
from app.auth import CustomerSession
from app.routers import merchants

OWNER = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"


class Response:
    status_code = 200

    def __init__(self, rows):
        self.rows = rows

    def json(self):
        return self.rows


class Database:
    def __init__(self, rows=None):
        self.rows = rows if rows is not None else []
        self.reads = []
        self.writes = []
        self.rpc_calls = []

    async def get(self, _url, **kwargs):
        self.reads.append(kwargs["params"])
        if _url.endswith("/localgo_support_refunds"):
            return Response([])
        return Response(self.rows)

    async def patch(self, _url, **kwargs):
        self.writes.append(kwargs)
        return Response(self.rows)

    async def post(self, url, **kwargs):
        self.rpc_calls.append((url, kwargs))
        return Response([{"paid_order_count": 2, "gross_items_cents": 2400,
                          "refunded_order_count": 1, "refunded_items_cents": 500,
                          "net_items_cents": 1900, "pending_refund_count": 0,
                          "missing_breakdown_count": 1}])


def setup(monkeypatch, rows=None):
    monkeypatch.setattr(config, "SUPABASE_SERVICE_ROLE_KEY", "service_stub")
    db = Database(rows)
    monkeypatch.setattr(merchants, "client", db)
    return db


def customer(uid=OWNER, role=None):
    return CustomerSession(UUID(uid), "verified", {"localgo_role": role} if role else {})


def edit():
    return merchants.OwnerEdit(cuisine="Bakery", local_business_opt_in=True,
        opening_hours={"mon": [merchants.HourWindow(open="09:00", close="17:00")]})


def test_public_directory_queries_only_published_profiles(monkeypatch):
    db = setup(monkeypatch, [{"id": "al-taib", "name": "Al Taib"}])
    result = asyncio.run(merchants.public_directory())
    assert result["merchants"] == [{"id": "al-taib", "name": "Al Taib", "is_open": True}]
    assert db.reads[0]["publication_status"] == "eq.published"
    assert "owner_id" not in db.reads[0]["select"]


def test_owner_listing_and_update_are_scoped(monkeypatch):
    db = setup(monkeypatch, [{"id": "al-taib"}])
    asyncio.run(merchants.owner_directory(customer()))
    assert db.reads[0]["owner_id"] == f"eq.{OWNER}"
    asyncio.run(merchants.owner_update("al-taib", edit(), customer()))
    query = db.writes[0]
    assert query["params"]["owner_id"] == f"eq.{OWNER}"
    assert query["json"]["local_business_opt_in"] is True
    assert query["json"]["opening_hours"] == {"mon": [{"open": "09:00", "close": "17:00"}]}
    assert "publication_status" not in query["json"]


def test_unowned_profile_cannot_be_updated(monkeypatch):
    setup(monkeypatch, [])
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_update("al-taib", edit(), customer(OTHER)))
    assert error.value.status_code == 404


def test_unowned_menu_cannot_be_read_or_changed(monkeypatch):
    db = setup(monkeypatch, [])
    monkeypatch.setattr(config, 'SERVER_CART_ENABLED', True)
    body = merchants.MenuEdit(name='Soup', category='Lunch', price_cents=800)
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_products('al-taib', customer(OTHER)))
    assert error.value.status_code == 404
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_create_product('al-taib', body, customer(OTHER)))
    assert error.value.status_code == 404
    assert db.rpc_calls == []


def test_menu_edit_requires_server_checkout(monkeypatch):
    setup(monkeypatch, [{'id': 'al-taib'}])
    body = merchants.MenuEdit(name='Soup', category='Lunch', price_cents=800)
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_create_product('al-taib', body, customer()))
    assert error.value.status_code == 503


def test_owned_menu_product_insert_scopes_merchant(monkeypatch):
    db = setup(monkeypatch, [{'id': 'al-taib'}])
    monkeypatch.setattr(config, 'SERVER_CART_ENABLED', True)
    writes = []
    async def post(_url, **kwargs):
        writes.append(kwargs['json'])
        response = Response([kwargs['json']])
        response.status_code = 201
        return response
    db.post = post
    body = merchants.MenuEdit(name=' Soup ', category=' Lunch ', price_cents=800)
    saved = asyncio.run(merchants.owner_create_product('al-taib', body, customer()))
    assert db.reads[0]['owner_id'] == f'eq.{OWNER}'
    assert saved['merchant_id'] == 'al-taib'
    assert saved['id'].startswith('lg-')
    assert writes[0]['price_cents'] == 800
    assert writes[0]['updated_by'] == OWNER


def test_paid_dispatch_uses_published_merchant_pickup_identity(monkeypatch):
    class IdentityDatabase(Database):
        async def get(self, _url, **kwargs):
            self.reads.append(kwargs['params'])
            return Response([{'name': 'New Kitchen', 'address': '100 Main, Montreal, QC'}])
    monkeypatch.setattr(config, 'SUPABASE_SERVICE_ROLE_KEY', 'service_stub')
    db = IdentityDatabase()
    monkeypatch.setattr(merchants, 'client', db)
    assert asyncio.run(merchants.published_restaurant_identity('new-kitchen')) == (
        'New Kitchen', '100 Main, Montreal, QC')
    assert db.reads[0]['publication_status'] == 'eq.published'
    assert db.reads[0]['merchant_type'] == 'eq.restaurant'


def test_only_admin_can_assign_owner_or_publish():
    from app.routers.commercial import require_admin
    with pytest.raises(HTTPException) as error:
        require_admin(customer(role="support"))
    assert error.value.status_code == 403


def test_admin_directory_requires_role_and_includes_owner(monkeypatch):
    db = setup(monkeypatch, [{"id": "al-taib", "owner_id": OWNER}])
    assert asyncio.run(merchants.admin_directory(customer(role="admin")))["merchants"][0]["owner_id"] == OWNER
    assert "owner_id" in db.reads[0]["select"]


def test_owner_order_inbox_checks_owner_and_projects_minimal_paid_rows(monkeypatch):
    db = setup(monkeypatch, [{"id": "al-taib"}])
    result = asyncio.run(merchants.owner_orders("al-taib", customer()))
    assert result["orders"] == [{"id": "al-taib", "refund_status": None}]
    assert db.reads[0]["owner_id"] == f"eq.{OWNER}"
    assert db.reads[1]["payment_intent_id"] == "not.is.null"
    assert "dropoff_address" not in db.reads[1]["select"]
    assert "customer_id" not in db.reads[1]["select"]
    assert db.reads[2]["order_id"] == "in.(al-taib)"

    db = setup(monkeypatch, [])
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_orders("al-taib", customer(OTHER)))
    assert error.value.status_code == 404
    assert len(db.reads) == 1


def test_owner_sales_checks_owner_before_service_rpc(monkeypatch):
    db = setup(monkeypatch, [{"id": "al-taib"}])
    result = asyncio.run(merchants.owner_sales("al-taib", customer()))
    assert result["gross_items_cents"] == 2400
    assert result["net_items_cents"] == 1900
    assert db.reads[0]["owner_id"] == f"eq.{OWNER}"
    assert db.rpc_calls[0][1]["json"] == {"p_merchant_id": "al-taib"}
    assert db.rpc_calls[0][1]["headers"]["apikey"] == "service_stub"

    db = setup(monkeypatch, [])
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_sales("al-taib", customer(OTHER)))
    assert error.value.status_code == 404
    assert db.rpc_calls == []


def test_owner_performance_checks_ownership_before_service_rpc(monkeypatch):
    db = setup(monkeypatch, [{'id': 'al-taib'}])
    async def post(url, **kwargs):
        db.rpc_calls.append((url, kwargs))
        return Response({'paid_orders_7d': 2, 'top_items': []})
    db.post = post
    result = asyncio.run(merchants.owner_performance('al-taib', customer()))
    assert result['paid_orders_7d'] == 2
    assert db.reads[0]['owner_id'] == f'eq.{OWNER}'
    assert db.rpc_calls[0][1]['json'] == {'p_merchant_id': 'al-taib'}
    db = setup(monkeypatch, [])
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.owner_performance('al-taib', customer(OTHER)))
    assert error.value.status_code == 404
    assert db.rpc_calls == []


def test_invalid_hours_and_ownership_claim_are_rejected():
    with pytest.raises(ValidationError):
        merchants.HourWindow(open="20:00", close="09:00")
    with pytest.raises(ValidationError):
        merchants.OwnerEdit(**edit().model_dump(), owner_id=OWNER)
    with pytest.raises(ValidationError):
        merchants.AdminEdit(owner_id=None, publication_status="published")


def test_montreal_hours_include_opening_and_exclude_closing_and_closed_days():
    hours = {"tue": [{"open": "09:00", "close": "17:00"}]}
    assert merchants._open_now(hours, datetime(2026, 12, 8, 14, 0, tzinfo=timezone.utc))
    assert not merchants._open_now(hours, datetime(2026, 12, 8, 22, 0, tzinfo=timezone.utc))
    assert merchants._open_now(hours, datetime(2026, 7, 7, 13, 0, tzinfo=timezone.utc))
    assert not merchants._open_now(hours, datetime(2026, 12, 9, 14, 0, tzinfo=timezone.utc))


def test_closed_restaurant_cannot_start_payment(monkeypatch):
    setup(monkeypatch, [{"publication_status": "published", "merchant_type": "restaurant",
                        "opening_hours": {}}])
    with pytest.raises(HTTPException) as error:
        asyncio.run(merchants.require_orderable("al-taib"))
    assert error.value.status_code == 409
    assert "closed" in error.value.detail


@pytest.mark.parametrize("row,allowed", [
    ({"publication_status": "published", "merchant_type": "restaurant"}, True),
    ({"publication_status": "draft", "merchant_type": "restaurant"}, False),
    ({"publication_status": "published", "merchant_type": "grocery"}, False),
    (None, False),
])
def test_only_published_restaurant_can_start_payment(monkeypatch, row, allowed):
    setup(monkeypatch, [row] if row else [])
    if allowed:
        asyncio.run(merchants.require_orderable("al-taib"))
    else:
        with pytest.raises(HTTPException) as error:
            asyncio.run(merchants.require_orderable("al-taib"))
        assert error.value.status_code == 409

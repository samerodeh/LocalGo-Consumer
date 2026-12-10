"""Merchant overrides are authoritative through cart and checkout."""
import pytest

from app import pricing
from app.cart.models import Cart, CartCommand, CartError
from app.cart.checkout import Checkout, CheckoutRepository
from app.cart.service import apply_command
from app.menu_catalog import base_catalog
from app.routers import catalog as public_catalog


def test_price_and_availability_reach_cart():
    rows = base_catalog()
    rows['cheese-pizza-slice'] = {**rows['cheese-pizza-slice'], 'price_cents': 700,
                                  'name': 'Cheese Slice Today'}
    cart = apply_command(Cart(), CartCommand(operation='add', cart_revision=0,
        product_id='cheese-pizza-slice', quantity=2), rows)
    assert cart.subtotal_cents == 1400
    assert cart.lines[0].name == 'Cheese Slice Today'
    rows['cheese-pizza-slice']['available'] = False
    with pytest.raises(CartError) as exc:
        apply_command(Cart(), CartCommand(operation='add', cart_revision=0,
            product_id='cheese-pizza-slice', quantity=1), rows)
    assert exc.value.code == 'ITEM_UNAVAILABLE'
    with pytest.raises(pricing.PricingError):
        pricing.quote([('cheese-pizza-slice', 1)], 0, catalog=rows)


def test_public_catalog_hides_unavailable_and_uses_edit(client, monkeypatch):
    rows = base_catalog()
    rows['cheese-pizza-slice'] = {**rows['cheese-pizza-slice'], 'price_cents': 700}
    rows['coke'] = {**rows['coke'], 'available': False}
    async def effective(): return rows
    async def directory(): return {'merchants': [{'id': 'al-taib', 'merchant_type': 'restaurant'}]}
    monkeypatch.setattr(public_catalog, 'effective_catalog', effective)
    monkeypatch.setattr(public_catalog, 'public_directory', directory)
    response = client.get('/v1/catalog/products')
    assert response.status_code == 200
    by_id = {row['product_id']: row for row in response.json()}
    assert by_id['cheese-pizza-slice']['price_cents'] == 700
    assert 'coke' not in by_id


def test_locked_checkout_refuses_price_edit():
    from uuid import uuid4
    import asyncio
    rows = base_catalog()
    cart = apply_command(Cart(), CartCommand(operation='add', cart_revision=0,
        product_id='cheese-pizza-slice', quantity=1), rows)
    record = Checkout(order_id=uuid4(), user_id=uuid4(), cart_revision=1,
                      cart=cart, tip_cents=0, status='pending')
    rows['cheese-pizza-slice'] = {**rows['cheese-pizza-slice'], 'price_cents': 700}
    class Repository(CheckoutRepository):
        def __init__(self): self.released = False
        async def update(self, _record, action, **_kwargs):
            self.released = action == 'release'
            return _record
    repo = Repository()
    with pytest.raises(CartError) as exc:
        asyncio.run(repo.prepare(record, rows))
    assert exc.value.code == 'CART_PRICE_CHANGED'
    assert repo.released

"""Driver tip records respect self-only RLS and known refunds."""
import asyncio

from app import config
from app.routers import orders
from test_order_history import TOKEN, fake_driver


class Response:
    status_code = 200
    text = ''
    def __init__(self, rows): self.rows = rows
    def json(self): return self.rows


class Database:
    def __init__(self): self.calls = []
    async def get(self, path, **kwargs):
        self.calls.append((path, kwargs))
        if path.endswith('/driver_orders'):
            return Response([
                {'order_id': 'one', 'updated_at': '2026-12-09T10:00:00Z',
                 'orders': {'order_number': '#LG-1', 'tip_cents': 300,
                            'payment_intent_id': 'pi_1', 'delivery_status': 'delivered'}},
                {'order_id': 'two', 'updated_at': '2026-12-09T11:00:00Z',
                 'orders': {'order_number': '#LG-2', 'tip_cents': 500,
                            'payment_intent_id': 'pi_2', 'delivery_status': 'delivered'}},
                {'order_id': 'old', 'updated_at': '2026-12-09T12:00:00Z',
                 'orders': {'order_number': '#LG-3', 'tip_cents': None,
                            'payment_intent_id': 'pi_3', 'delivery_status': 'delivered'}},
            ])
        return Response([{'order_id': 'two'}])


def test_driver_tips_exclude_refunds_and_unverified_rows(monkeypatch):
    monkeypatch.setattr(config, 'SUPABASE_CONFIGURED', True)
    monkeypatch.setattr(config, 'SUPABASE_SERVICE_ROLE_KEY', 'service_stub')
    db = Database()
    monkeypatch.setattr(orders, 'client', db)
    monkeypatch.setattr(orders, '_require_driver', fake_driver)
    result = asyncio.run(orders.driver_recorded_tips(f'Bearer {TOKEN}'))
    assert result['total_tip_cents'] == 300
    assert result['delivered_orders'] == 1
    assert result['withheld_refunds'] == 1
    assert result['unverified_orders'] == 1
    assert result['tips'][0]['order_number'] == '#LG-1'
    assert db.calls[0][1]['headers']['Authorization'] == f'Bearer {TOKEN}'
    assert 'driver_id' not in db.calls[0][1]['params']


def test_driver_tips_require_sign_in(client, monkeypatch):
    monkeypatch.setattr(config, 'SUPABASE_CONFIGURED', True)
    monkeypatch.setattr(config, 'SUPABASE_SERVICE_ROLE_KEY', 'service_stub')
    assert client.get('/v1/driver/tips').status_code == 401

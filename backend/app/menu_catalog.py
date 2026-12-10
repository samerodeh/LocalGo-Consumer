"""Effective menu: committed base plus merchant-owned database edits."""

import json
from pathlib import Path

import httpx
from fastapi import HTTPException

from . import config
from .postgrest import REST_URL, client, headers

BASE_PATH = Path(__file__).with_name('menu_prices.json')


def base_catalog() -> dict[str, dict]:
    try:
        entries = json.loads(BASE_PATH.read_text(encoding='utf-8'))
        return {row['id']: {**row, 'available': True, 'image_url': None} for row in entries}
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(503, 'The menu is unavailable.') from None


async def effective_catalog() -> dict[str, dict]:
    products = base_catalog()
    if not config.SERVER_CART_ENABLED:
        return products
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, 'The managed menu is unavailable.')
    try:
        response = await client.get(f'{REST_URL}/localgo_menu_products',
            headers=headers(service=True), params={'select': '*', 'limit': '10000'})
        if response.status_code != 200 or not isinstance(response.json(), list):
            raise ValueError('menu storage failed')
        for row in response.json():
            product_id = row['id']
            if product_id in products and products[product_id]['merchant_id'] != row['merchant_id']:
                raise ValueError('menu owner mismatch')
            products[product_id] = {**row, 'id': product_id}
        return products
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(503, 'The managed menu is unavailable.') from None


def available_catalog(products: dict[str, dict]) -> dict[str, dict]:
    return {key: row for key, row in products.items() if row.get('available', True)}

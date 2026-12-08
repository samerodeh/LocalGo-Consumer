"""Public canonical product IDs, names and prices shared by app and Goer."""
import json
from pathlib import Path

from fastapi import APIRouter, HTTPException
from .. import pricing
from .merchants import public_directory

router = APIRouter(prefix='/v1/catalog', tags=['catalog'])


@router.get('/products')
async def products():
    try:
        directory = await public_directory()
        published = {item['id'] for item in directory['merchants']
                     if item['merchant_type'] == 'restaurant'}
        entries = json.loads((Path(pricing.__file__).parent / 'menu_prices.json').read_text(encoding='utf-8'))
        return [{ 'product_id': item['id'], 'merchant_id': item['merchant_id'], 'name': item['name'],
                  'category': item.get('category', 'Other'), 'description': item.get('description', ''),
                  'price_cents': item['price_cents'], 'currency': 'CAD', 'option_groups': [],
                  'allows_notes': False, 'image_url': None } for item in entries
                if item['merchant_id'] in published]
    except (OSError, ValueError, KeyError, TypeError):
        raise HTTPException(503, 'The authoritative catalog is unavailable.') from None

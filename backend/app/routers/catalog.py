"""Public canonical product IDs, names and prices shared by app and Goer."""
from fastapi import APIRouter, HTTPException
from ..menu_catalog import effective_catalog
from .merchants import public_directory

router = APIRouter(prefix='/v1/catalog', tags=['catalog'])


@router.get('/products')
async def products():
    try:
        directory = await public_directory()
        published = {item['id'] for item in directory['merchants']
                     if item['merchant_type'] == 'restaurant'}
        entries = (await effective_catalog()).values()
        return [{ 'product_id': item['id'], 'merchant_id': item['merchant_id'], 'name': item['name'],
                  'category': item.get('category', 'Other'), 'description': item.get('description', ''),
                  'price_cents': item['price_cents'], 'currency': 'CAD', 'option_groups': [],
                  'allows_notes': False, 'image_url': item.get('image_url') } for item in entries
                if item['merchant_id'] in published and item.get('available', True)]
    except (ValueError, KeyError, TypeError):
        raise HTTPException(503, 'The authoritative catalog is unavailable.') from None

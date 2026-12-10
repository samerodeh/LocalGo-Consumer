"""Managed Montreal merchant profiles and owner-scoped edits."""

from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers
from ..menu_catalog import effective_catalog
from .commercial import require_admin

router = APIRouter(prefix="/v1/merchants", tags=["merchants"])
Customer = Annotated[CustomerSession, Depends(require_customer)]
Admin = Annotated[CustomerSession, Depends(require_admin)]
PUBLIC_FIELDS = ("id,name,cuisine,address,merchant_type,local_business_opt_in,"
                 "opening_hours,delivery_eta_minutes,delivery_fee_cents")
OWNER_FIELDS = f"{PUBLIC_FIELDS},publication_status,updated_at"
ADMIN_FIELDS = f"{OWNER_FIELDS},owner_id"
DAYS = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
MONTREAL = ZoneInfo("America/Toronto")


def _ready() -> None:
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Merchant directory is not configured")


def _open_now(hours: dict | None, at: datetime | None = None) -> bool:
    """Hours are Montreal wall time; a missing schedule means not configured."""
    if hours is None:
        return True
    local = (at or datetime.now(timezone.utc)).astimezone(MONTREAL)
    now = local.strftime("%H:%M")
    try:
        windows = hours.get(WEEKDAYS[local.weekday()], [])
        return any(window["open"] <= now < window["close"] for window in windows)
    except (AttributeError, KeyError, TypeError):
        return False


async def require_orderable(merchant_id: str) -> None:
    """Do not start a charge for a draft or unsupported merchant."""
    _ready()
    response = await client.get(
        f"{REST_URL}/localgo_merchants", headers=headers(service=True),
        params={"id": f"eq.{merchant_id}", "select": "publication_status,merchant_type,opening_hours", "limit": "1"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not check merchant availability")
    rows = response.json()
    if not rows or rows[0].get("publication_status") != "published" or rows[0].get("merchant_type") != "restaurant":
        raise HTTPException(409, "This merchant is not taking LocalGO orders yet")
    if not _open_now(rows[0].get("opening_hours")):
        raise HTTPException(409, "This merchant is closed right now. Please return during its opening hours.")


async def published_restaurant_identity(merchant_id: str) -> tuple[str, str]:
    """Server-owned pickup identity for a paid dispatch row."""
    _ready()
    response = await client.get(f'{REST_URL}/localgo_merchants', headers=headers(service=True),
        params={'id': f'eq.{merchant_id}', 'publication_status': 'eq.published',
                'merchant_type': 'eq.restaurant', 'select': 'name,address', 'limit': '1'})
    if response.status_code != 200:
        raise HTTPException(503, 'Could not load the restaurant pickup location')
    rows = response.json()
    if not rows:
        raise HTTPException(409, 'Checkout restaurant is unavailable.')
    return rows[0]['name'], rows[0]['address']


class HourWindow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    open: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    close: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")

    @field_validator("close")
    @classmethod
    def closes_after_open(cls, value: str, info) -> str:
        if info.data.get("open") and value <= info.data["open"]:
            raise ValueError("Closing time must be after opening time")
        return value


class OwnerEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cuisine: str = Field(max_length=120)
    local_business_opt_in: bool
    opening_hours: dict[str, list[HourWindow]] | None

    @field_validator("opening_hours")
    @classmethod
    def valid_days(cls, value: dict | None) -> dict | None:
        if value is not None and (set(value) - DAYS or any(len(windows) > 3 for windows in value.values())):
            raise ValueError("Use up to three opening windows per weekday")
        return value


class AdminEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    owner_id: UUID | None
    publication_status: Literal["draft", "published"]

    @model_validator(mode="after")
    def published_needs_owner(self):
        if self.publication_status == "published" and self.owner_id is None:
            raise ValueError("Assign a merchant owner before publishing")
        return self


class MenuEdit(BaseModel):
    model_config = ConfigDict(extra='forbid')
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=80)
    description: str = Field(default='', max_length=1000)
    price_cents: int = Field(ge=1, le=100000, strict=True)
    available: bool = True
    image_url: str | None = Field(default=None, max_length=1000, pattern=r'^https://')

    @field_validator('name', 'category')
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('Name and category cannot be blank')
        return value.strip()


def _managed_menu_ready() -> None:
    _ready()
    if not config.SERVER_CART_ENABLED:
        raise HTTPException(503, 'Merchant menu edits require server checkout.')


@router.get('/mine/{merchant_id}/products')
async def owner_products(merchant_id: str, customer: Customer):
    await _require_owned(merchant_id, customer)
    products = await effective_catalog()
    return {'products': [row for row in products.values() if row['merchant_id'] == merchant_id]}


@router.post('/mine/{merchant_id}/products', status_code=201)
async def owner_create_product(merchant_id: str, body: MenuEdit, customer: Customer):
    _managed_menu_ready()
    await _require_owned(merchant_id, customer)
    product_id = f'lg-{uuid4()}'
    row = {'id': product_id, 'merchant_id': merchant_id, **body.model_dump(),
           'name': body.name.strip(), 'category': body.category.strip(),
           'description': body.description.strip(), 'updated_by': str(customer.user_id)}
    response = await client.post(f'{REST_URL}/localgo_menu_products',
        headers=headers(service=True, prefer='return=representation'), json=row)
    if response.status_code != 201 or not response.json():
        raise HTTPException(503, 'Could not add menu product')
    return response.json()[0]


@router.put('/mine/{merchant_id}/products/{product_id}')
async def owner_update_product(merchant_id: str, product_id: str, body: MenuEdit, customer: Customer):
    _managed_menu_ready()
    await _require_owned(merchant_id, customer)
    products = await effective_catalog()
    old = products.get(product_id)
    if old is None or old['merchant_id'] != merchant_id:
        raise HTTPException(404, 'Menu product not found')
    row = {'id': product_id, 'merchant_id': merchant_id, **body.model_dump(),
           'name': body.name.strip(), 'category': body.category.strip(),
           'description': body.description.strip(), 'updated_by': str(customer.user_id),
           'updated_at': datetime.now(timezone.utc).isoformat()}
    response = await client.post(f'{REST_URL}/localgo_menu_products',
        headers=headers(service=True, prefer='resolution=merge-duplicates,return=representation'), json=row)
    if response.status_code not in (200, 201) or not response.json():
        raise HTTPException(503, 'Could not save menu product')
    return response.json()[0]


@router.get("")
async def public_directory():
    _ready()
    response = await client.get(
        f"{REST_URL}/localgo_merchants", headers=headers(service=True),
        params={"publication_status": "eq.published", "select": PUBLIC_FIELDS,
                "order": "name.asc", "limit": "200"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load merchants")
    return {"merchants": [{**row, "is_open": _open_now(row.get("opening_hours"))}
                         for row in response.json()]}


@router.get("/mine")
async def owner_directory(customer: Customer):
    _ready()
    response = await client.get(
        f"{REST_URL}/localgo_merchants", headers=headers(service=True),
        params={"owner_id": f"eq.{customer.user_id}", "select": OWNER_FIELDS,
                "order": "name.asc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load your merchant profiles")
    return {"merchants": response.json()}


@router.get("/admin")
async def admin_directory(_admin: Admin):
    _ready()
    response = await client.get(
        f"{REST_URL}/localgo_merchants", headers=headers(service=True),
        params={"select": ADMIN_FIELDS, "order": "name.asc", "limit": "200"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load merchant administration")
    return {"merchants": response.json()}


@router.get("/mine/{merchant_id}/orders")
async def owner_orders(merchant_id: str, customer: Customer):
    """Paid order inbox, with no customer address or payment details."""
    await _require_owned(merchant_id, customer)
    response = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"merchant_id": f"eq.{merchant_id}",
                "payment_intent_id": "not.is.null",
                "select": "id,order_number,created_at,items,item_count,order_total,delivery_status",
                "order": "created_at.desc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load merchant orders")
    orders = response.json()
    if not orders:
        return {"orders": []}
    refunds = await client.get(
        f"{REST_URL}/localgo_support_refunds", headers=headers(service=True),
        params={"order_id": f"in.({','.join(row['id'] for row in orders)})",
                "select": "order_id,status"},
    )
    if refunds.status_code != 200:
        raise HTTPException(503, "Could not load merchant refund statuses")
    refund_by_order = {row["order_id"]: row["status"] for row in refunds.json()}
    return {"orders": [{**row, "refund_status": refund_by_order.get(row["id"])}
                       for row in orders]}


async def _require_owned(merchant_id: str, customer: CustomerSession) -> None:
    _ready()
    owned = await client.get(
        f"{REST_URL}/localgo_merchants", headers=headers(service=True),
        params={"id": f"eq.{merchant_id}", "owner_id": f"eq.{customer.user_id}",
                "select": "id", "limit": "1"},
    )
    if owned.status_code != 200:
        raise HTTPException(503, "Could not check merchant ownership")
    if not owned.json():
        raise HTTPException(404, "Merchant profile not found")


@router.get("/mine/{merchant_id}/sales")
async def owner_sales(merchant_id: str, customer: Customer):
    """Gross and refund-adjusted item value, not merchant settlement."""
    await _require_owned(merchant_id, customer)
    response = await client.post(
        f"{REST_URL}/rpc/localgo_merchant_sales",
        headers=headers(service=True), json={"p_merchant_id": merchant_id},
    )
    if response.status_code != 200 or not response.json():
        raise HTTPException(503, "Could not load merchant sales")
    return response.json()[0]


@router.get('/mine/{merchant_id}/performance')
async def owner_performance(merchant_id: str, customer: Customer):
    """Recent paid order activity and verified receipt item popularity."""
    await _require_owned(merchant_id, customer)
    response = await client.post(f'{REST_URL}/rpc/localgo_merchant_performance',
        headers=headers(service=True), json={'p_merchant_id': merchant_id})
    if response.status_code != 200 or not isinstance(response.json(), dict):
        raise HTTPException(503, 'Could not load merchant performance')
    return response.json()


@router.put("/mine/{merchant_id}")
async def owner_update(merchant_id: str, body: OwnerEdit, customer: Customer):
    _ready()
    response = await client.patch(
        f"{REST_URL}/localgo_merchants",
        headers=headers(service=True, prefer="return=representation"),
        params={"id": f"eq.{merchant_id}", "owner_id": f"eq.{customer.user_id}",
                "select": OWNER_FIELDS},
        json={"cuisine": body.cuisine.strip(),
              "local_business_opt_in": body.local_business_opt_in,
              "opening_hours": {day: [window.model_dump() for window in windows]
                                for day, windows in body.opening_hours.items()} if body.opening_hours else None,
              "updated_at": datetime.now(timezone.utc).isoformat()},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not save merchant profile")
    rows = response.json()
    if not rows:
        raise HTTPException(404, "Merchant profile not found")
    return rows[0]


@router.put("/admin/{merchant_id}")
async def admin_update(merchant_id: str, body: AdminEdit, admin: Admin):
    _ready()
    response = await client.patch(
        f"{REST_URL}/localgo_merchants",
        headers=headers(service=True, prefer="return=representation"),
        params={"id": f"eq.{merchant_id}", "select": ADMIN_FIELDS},
        json={"owner_id": str(body.owner_id) if body.owner_id else None,
              "publication_status": body.publication_status,
              "updated_at": datetime.now(timezone.utc).isoformat()},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not update merchant")
    rows = response.json()
    if not rows:
        raise HTTPException(404, "Merchant not found")
    return rows[0]

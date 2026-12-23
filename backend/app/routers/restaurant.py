"""The restaurant tablet's API, plus the customer's side of a missing item.

Every restaurant route checks that the signed-in account owns that merchant.
No customer address, phone or payment detail is returned to the tablet.
"""

from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import config
from .. import restaurant_flow as flow
from ..auth import CustomerSession, require_customer
from ..menu_catalog import effective_catalog
from ..postgrest import REST_URL, client, headers
from .merchants import MONTREAL

router = APIRouter(tags=["restaurant"])
User = Annotated[CustomerSession, Depends(require_customer)]


async def _owned(merchant_id: str, user: CustomerSession) -> dict:
    res = await client.get(f"{REST_URL}/localgo_merchants", headers=headers(service=True), params={
        "id": f"eq.{merchant_id}", "owner_id": f"eq.{user.user_id}",
        "select": "id,name,address,uses_tablet,paused_until", "limit": "1"})
    if res.status_code != 200:
        raise HTTPException(503, "Could not check your restaurant")
    rows = res.json()
    if not rows:
        raise HTTPException(403, "This account does not manage that restaurant")
    return rows[0]


async def _owned_order(merchant_id: str, order_id: UUID, user: CustomerSession) -> dict:
    await _owned(merchant_id, user)
    order = await flow.load(str(order_id))
    if order.get("merchant_id") != merchant_id:
        raise HTTPException(404, "Order not found")
    return order


def _view(row: dict) -> dict:
    labels = row.get("items") or []
    lines = row.get("receipt_lines") or []
    return {
        "id": row["id"],
        "number": row["order_number"],
        "customer": (row.get("customer_name") or "").split(" ")[0],
        "status": row["restaurant_status"],
        "since": row.get("restaurant_status_at"),
        "createdAt": row.get("created_at"),
        "prepMinutes": row.get("prep_minutes"),
        "unavailable": row.get("unavailable_item_ids") or [],
        "cancelReason": row.get("cancel_reason"),
        "driver": row.get("delivery_status") if row.get("accepted_by") else None,
        "subtotalCents": row.get("items_subtotal_cents"),
        "lines": [{"id": line["item_id"], "name": line["name"], "quantity": line["quantity"],
                   "label": labels[i] if len(labels) == len(lines) else f"{line['quantity']}× {line['name']}"}
                  for i, line in enumerate(lines)],
    }


@router.get("/v1/restaurant/config")
async def web_config():
    """What the tablet page needs to sign in. Both values are public by design."""
    return {"supabaseUrl": config.SUPABASE_URL, "supabaseKey": config.SUPABASE_ANON_KEY}


@router.get("/v1/restaurant/me")
async def my_restaurants(user: User):
    res = await client.get(f"{REST_URL}/localgo_merchants", headers=headers(service=True), params={
        "owner_id": f"eq.{user.user_id}", "select": "id,name,uses_tablet,paused_until", "order": "name"})
    if res.status_code != 200:
        raise HTTPException(503, "Could not load your restaurant")
    return {"restaurants": res.json()}


@router.get("/v1/restaurant/{merchant_id}/orders")
async def orders(merchant_id: str, user: User):
    merchant = await _owned(merchant_id, user)
    since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    res = await client.get(f"{REST_URL}/orders", headers=headers(service=True), params={
        "merchant_id": f"eq.{merchant_id}", "created_at": f"gte.{since}",
        "restaurant_status": "in.(new,awaiting_customer,processing,preparing,ready,cancelled)",
        "select": "*", "order": "created_at.asc", "limit": "200"})
    if res.status_code != 200:
        raise HTTPException(503, "Could not load orders")
    return {"restaurant": merchant, "orders": [_view(row) for row in res.json()]}


class Accept(BaseModel):
    prep_minutes: int = Field(ge=1, le=180)


class Missing(Accept):
    item_ids: list[str] = Field(min_length=1, max_length=100)
    mark_sold_out: bool = True


class Reject(BaseModel):
    reason: Literal["busy", "closed", "other"] = "other"


REASONS = {"busy": "The restaurant is too busy", "closed": "The restaurant is closed",
           "other": "The restaurant could not take this order"}


@router.post("/v1/restaurant/{merchant_id}/orders/{order_id}/accept")
async def accept(merchant_id: str, order_id: UUID, body: Accept, user: User):
    await _owned_order(merchant_id, order_id, user)
    return _view(await flow.start_preparing(str(order_id), "new", body.prep_minutes))


@router.post("/v1/restaurant/{merchant_id}/orders/{order_id}/unavailable")
async def unavailable(merchant_id: str, order_id: UUID, body: Missing, user: User):
    order = await _owned_order(merchant_id, order_id, user)
    result = await flow.report_missing(str(order_id), body.item_ids, body.prep_minutes)
    if body.mark_sold_out:
        on_order = {line["item_id"] for line in order.get("receipt_lines") or []}
        for item_id in set(body.item_ids) & on_order:
            await _set_sold_out(merchant_id, item_id, _end_of_day())
    return _view(result)


@router.post("/v1/restaurant/{merchant_id}/orders/{order_id}/reject")
async def reject(merchant_id: str, order_id: UUID, body: Reject, user: User):
    await _owned_order(merchant_id, order_id, user)
    return _view(await flow.cancel(str(order_id), "new", REASONS[body.reason]))


@router.post("/v1/restaurant/{merchant_id}/orders/{order_id}/ready")
async def ready(merchant_id: str, order_id: UUID, user: User):
    await _owned_order(merchant_id, order_id, user)
    row = await flow.move(str(order_id), "preparing", "ready")
    if row is None:
        raise HTTPException(409, "This order has already changed. Refresh and check it.")
    return _view(row)


def _end_of_day() -> str:
    tomorrow = datetime.now(MONTREAL) + timedelta(days=1)
    return tomorrow.replace(hour=4, minute=0, second=0, microsecond=0).isoformat()


async def _set_sold_out(merchant_id: str, item_id: str, until: str | None) -> None:
    res = await client.post(f"{REST_URL}/localgo_sold_out",
                            headers=headers(service=True, prefer="resolution=merge-duplicates,return=minimal"),
                            params={"on_conflict": "merchant_id,item_id"},
                            json={"merchant_id": merchant_id, "item_id": item_id, "until": until})
    if res.status_code not in (200, 201, 204):
        raise HTTPException(503, "Could not mark the item sold out")


@router.get("/v1/restaurant/{merchant_id}/menu")
async def menu(merchant_id: str, user: User):
    await _owned(merchant_id, user)
    out = await flow.sold_out_ids(merchant_id)
    items = [{"id": item_id, "name": row["name"], "soldOut": item_id in out}
             for item_id, row in (await effective_catalog()).items() if row.get("merchant_id") == merchant_id]
    return {"items": items}


class SoldOut(BaseModel):
    item_id: str = Field(min_length=1, max_length=200)
    state: Literal["available", "today", "until_further_notice"]


@router.put("/v1/restaurant/{merchant_id}/sold-out")
async def sold_out(merchant_id: str, body: SoldOut, user: User):
    await _owned(merchant_id, user)
    if body.state == "available":
        res = await client.delete(f"{REST_URL}/localgo_sold_out", headers=headers(service=True),
                                  params={"merchant_id": f"eq.{merchant_id}", "item_id": f"eq.{body.item_id}"})
        if res.status_code not in (200, 204):
            raise HTTPException(503, "Could not update the item")
    else:
        await _set_sold_out(merchant_id, body.item_id, _end_of_day() if body.state == "today" else None)
    return {"ok": True}


class Pause(BaseModel):
    minutes: int | None = Field(default=None, ge=5, le=720)


@router.put("/v1/restaurant/{merchant_id}/pause")
async def pause(merchant_id: str, body: Pause, user: User):
    await _owned(merchant_id, user)
    until = (datetime.now(timezone.utc) + timedelta(minutes=body.minutes)).isoformat() if body.minutes else None
    res = await client.patch(f"{REST_URL}/localgo_merchants", headers=headers(service=True, prefer="return=minimal"),
                             params={"id": f"eq.{merchant_id}"}, json={"paused_until": until})
    if res.status_code not in (200, 204):
        raise HTTPException(503, "Could not update the restaurant")
    return {"pausedUntil": until}


# ---- customer side ---------------------------------------------------------

async def _customers_order(order_id: UUID, user: CustomerSession) -> dict:
    order = await flow.load(str(order_id))
    if order.get("customer_id") != str(user.user_id):
        raise HTTPException(404, "Order not found")
    return order


def _customer_view(order: dict) -> dict:
    missing = order.get("unavailable_item_ids") or []
    lines = order.get("receipt_lines") or []
    gone = [line for line in lines if line["item_id"] in missing]
    waiting = order.get("restaurant_status") == "awaiting_customer"
    total = round(float(order["order_total"]) * 100)
    deadline = flow.parse_time(order.get("restaurant_status_at"))
    return {
        "status": order.get("restaurant_status"),
        "prepMinutes": order.get("prep_minutes"),
        "payment": order.get("payment_state"),
        "cancelReason": order.get("cancel_reason"),
        "totalCents": total,
        # Once something was dropped, what the receipt on the phone should show.
        "keptItemIds": [line["item_id"] for line in lines] if missing and not waiting else None,
        "subtotalCents": order.get("items_subtotal_cents"),
        "missing": [line["name"] for line in gone] if waiting else [],
        "newTotalCents": total - sum(line["line_total_cents"] for line in gone) if waiting else None,
        "answerBy": (deadline + flow.CUSTOMER_WINDOW).isoformat() if waiting and deadline else None,
    }


@router.get("/v1/orders/{order_id}/restaurant")
async def restaurant_state(order_id: UUID, user: User):
    return _customer_view(await _customers_order(order_id, user))


class Decision(BaseModel):
    choice: Literal["continue", "cancel"]


@router.post("/v1/orders/{order_id}/decision")
async def decide(order_id: UUID, body: Decision, user: User):
    await _customers_order(order_id, user)
    if body.choice == "continue":
        row = await flow.start_preparing(str(order_id), "awaiting_customer")
    else:
        row = await flow.cancel(str(order_id), "awaiting_customer", "You cancelled the order")
    return _customer_view(row)


@router.get("/v1/merchants/{merchant_id}/availability")
async def availability(merchant_id: str):
    settings = await flow.tablet_settings(merchant_id)
    if not settings.get("uses_tablet"):
        return {"pausedUntil": None, "soldOut": []}
    paused = flow.parse_time(settings.get("paused_until"))
    return {"pausedUntil": settings["paused_until"] if paused and paused > flow.now() else None,
            "soldOut": sorted(await flow.sold_out_ids(merchant_id))}

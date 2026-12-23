"""Order states between a paid checkout and the driver, for restaurants on a tablet.

    new ──accept──────────────────────────────► preparing ──► ready
     │ └─items missing─► awaiting_customer ─continue─┘
     └─reject / no answer in time──────────► cancelled

The card is only held at checkout. It is charged when the order enters
`preparing` (less anything unavailable) and released if it is cancelled.

Every change first claims the row with a conditional update, so two taps, a
timeout and a customer answering at the same moment cannot charge twice.
`processing` is that claim.
"""

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

import stripe
from fastapi import HTTPException

from . import config
from .postgrest import REST_URL, client, headers
from .routers.notify import NotifyBody, send_notification, send_user_push

ACCEPT_WINDOW = timedelta(minutes=10)
ALERT_AFTER = timedelta(minutes=5)
CUSTOMER_WINDOW = timedelta(minutes=5)
STUCK_AFTER = timedelta(minutes=2)
DEFAULT_PREP_MINUTES = 20


def now() -> datetime:
    return datetime.now(timezone.utc)


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


async def tablet_settings(merchant_id: str | None) -> dict[str, Any]:
    """uses_tablet / paused_until for a merchant.

    A database without the migration answers 400 (unknown column): that means no
    restaurant is on a tablet. Any other failure is an error, never a silent
    "no tablet", which would charge the card and skip the restaurant.
    """
    off = {"uses_tablet": False, "paused_until": None}
    if not merchant_id or not config.SUPABASE_SERVICE_ROLE_KEY:
        return off
    res = await client.get(f"{REST_URL}/localgo_merchants", headers=headers(service=True),
                           params={"id": f"eq.{merchant_id}", "select": "uses_tablet,paused_until", "limit": "1"})
    if res.status_code == 400:
        return off
    if res.status_code != 200:
        raise HTTPException(503, "Could not check the restaurant")
    rows = res.json()
    return rows[0] if rows else off


async def sold_out_ids(merchant_id: str) -> set[str]:
    res = await client.get(f"{REST_URL}/localgo_sold_out", headers=headers(service=True),
                           params={"merchant_id": f"eq.{merchant_id}", "select": "item_id,until"})
    if res.status_code == 404:  # table not created yet
        return set()
    if res.status_code != 200:
        raise HTTPException(503, "Could not check what is sold out")
    return {row["item_id"] for row in res.json()
            if row.get("until") is None or parse_time(row["until"]) > now()}


async def check_can_order(merchant_id: str, item_ids: list[str]) -> bool:
    """Refuse a checkout the kitchen cannot take. Returns uses_tablet."""
    settings = await tablet_settings(merchant_id)
    if not settings.get("uses_tablet"):
        return False
    paused = parse_time(settings.get("paused_until"))
    if paused and paused > now():
        raise HTTPException(409, "This restaurant has paused orders for now. Please try again later.")
    if set(item_ids) & await sold_out_ids(merchant_id):
        raise HTTPException(409, "Something in your cart just sold out. Remove it and try again.")
    return True


async def load(order_id: str) -> dict[str, Any]:
    res = await client.get(f"{REST_URL}/orders", headers=headers(service=True),
                           params={"id": f"eq.{order_id}", "select": "*", "limit": "1"})
    if res.status_code != 200:
        raise HTTPException(503, "Could not load the order")
    rows = res.json()
    if not rows:
        raise HTTPException(404, "Order not found")
    return rows[0]


async def move(order_id: str, expected: str, target: str, **fields: Any) -> dict[str, Any] | None:
    """Set restaurant_status only if it is still `expected`. None = lost the race."""
    res = await client.patch(
        f"{REST_URL}/orders", headers=headers(service=True, prefer="return=representation"),
        params={"id": f"eq.{order_id}", "restaurant_status": f"eq.{expected}"},
        json={"restaurant_status": target, "restaurant_status_at": now().isoformat(), **fields},
    )
    if res.status_code != 200:
        raise HTTPException(503, "Could not update the order")
    rows = res.json()
    return rows[0] if rows else None


async def _claim(order_id: str, expected: str) -> dict[str, Any]:
    row = await move(order_id, expected, "processing")
    if row is None:
        raise HTTPException(409, "This order has already changed. Refresh and check it.")
    return row


async def _push_customer(order: dict[str, Any], title: str, body: str) -> None:
    if not order.get("customer_id"):
        return
    try:
        await send_user_push(order["customer_id"], title, body,
                             {"orderId": order["id"], "kind": "restaurant_update"})
    except Exception as exc:  # noqa: BLE001 - a push never undoes a charge
        print(f"[restaurant] push failed: {exc}")


def _without(order: dict[str, Any], missing: list[str]) -> dict[str, Any]:
    """The order's money and items once the missing lines are taken off.
    Delivery fee and tip do not change."""
    lines = order.get("receipt_lines") or []
    labels = order.get("items") or []
    keep = [i for i, line in enumerate(lines) if line["item_id"] not in missing]
    removed = sum(line["line_total_cents"] for line in lines if line["item_id"] in missing)
    total = round(float(order["order_total"]) * 100) - removed
    return {
        "receipt_lines": [lines[i] for i in keep],
        # Labels are written in the same order as the receipt lines.
        "items": [labels[i] for i in keep] if len(labels) == len(lines) else labels,
        "item_count": sum(lines[i]["quantity"] for i in keep),
        "items_subtotal_cents": order["items_subtotal_cents"] - removed,
        "order_total": total / 100,
    }


async def start_preparing(order_id: str, expected: str, prep_minutes: int | None = None) -> dict[str, Any]:
    """Charge the held amount (less missing items) and release the order to drivers."""
    order = await _claim(order_id, expected)
    missing = (order.get("unavailable_item_ids") or []) if expected == "awaiting_customer" else []
    changes = _without(order, missing) if missing else {}
    cents = round(float(changes.get("order_total", order["order_total"])) * 100)
    charged = order.get("payment_state")
    if order.get("payment_state") == "held":
        stripe.api_key = config.STRIPE_SECRET_KEY
        try:
            stripe.PaymentIntent.capture(order["payment_intent_id"], amount_to_capture=cents)
            charged = "charged"
        except stripe.StripeError as exc:
            print(f"[restaurant] capture failed order={order_id}: {type(exc).__name__}: {exc}")
            status = _intent_status(order["payment_intent_id"])
            if status == "succeeded":
                charged = "charged"
            elif status == "canceled":
                await move(order_id, "processing", "cancelled", payment_state="released",
                           cancel_reason="The card hold expired")
                raise HTTPException(409, "The customer's card hold expired, so this order was cancelled.") from None
            else:
                await move(order_id, "processing", expected)
                raise HTTPException(502, "Could not charge the card. Try again.") from None
    elif missing:
        _refund(order, round(float(order["order_total"]) * 100) - cents, "partial")

    minutes = prep_minutes or order.get("prep_minutes") or DEFAULT_PREP_MINUTES
    row = await move(order_id, "processing", "preparing", prep_minutes=minutes,
                     payment_state=charged, **changes)
    try:
        await send_notification(NotifyBody(orderId=order_id, kind="new_order"))
    except Exception as exc:  # noqa: BLE001
        print(f"[restaurant] driver alert failed: {exc}")
    await _push_customer(order, "Your food is being prepared",
                         f"{order['restaurant_name']} accepted {order['order_number']}. About {minutes} min to cook.")
    return row or order


def _intent_status(intent_id: str) -> str | None:
    try:
        return stripe.PaymentIntent.retrieve(intent_id).status
    except stripe.StripeError:
        return None


def _refund(order: dict[str, Any], cents: int, tag: str) -> None:
    """Only reachable if a card was already charged before the restaurant answered."""
    if order.get("payment_state") != "charged" or not config.STRIPE_CONFIGURED or cents <= 0:
        return
    stripe.api_key = config.STRIPE_SECRET_KEY
    try:
        stripe.Refund.create(payment_intent=order["payment_intent_id"], amount=cents,
                             idempotency_key=f"localgo-{tag}-refund-{order['id']}")
    except stripe.StripeError as exc:
        print(f"[restaurant] REFUND FAILED order={order['id']} cents={cents}: {exc}")
        raise HTTPException(502, "The refund failed. Contact LocalGO.") from None


async def cancel(order_id: str, expected: str, reason: str) -> dict[str, Any]:
    order = await _claim(order_id, expected)
    state = order.get("payment_state")
    try:
        if state == "held":
            stripe.api_key = config.STRIPE_SECRET_KEY
            try:
                stripe.PaymentIntent.cancel(order["payment_intent_id"])
            except stripe.StripeError as exc:
                if _intent_status(order["payment_intent_id"]) != "canceled":
                    print(f"[restaurant] release failed order={order_id}: {exc}")
                    raise HTTPException(502, "Could not release the payment. Try again.") from None
            state = "released"
        elif state == "charged":
            _refund(order, round(float(order["order_total"]) * 100), "cancel")
            state = "refunded"
    except HTTPException:
        await move(order_id, "processing", expected)
        raise
    row = await move(order_id, "processing", "cancelled", payment_state=state, cancel_reason=reason)
    money = "You were not charged." if state in ("released", None) else "Your money is being refunded."
    await _push_customer(order, "Your order was cancelled", f"{order['order_number']}: {reason}. {money}")
    return row or order


async def report_missing(order_id: str, item_ids: list[str], prep_minutes: int) -> dict[str, Any]:
    order = await load(order_id)
    lines = order.get("receipt_lines") or []
    on_order = {line["item_id"] for line in lines}
    missing = sorted(set(item_ids) & on_order)
    if not missing:
        raise HTTPException(422, "Those items are not on this order")
    if set(missing) == on_order:
        return await cancel(order_id, "new", "Nothing on the order is available")
    row = await move(order_id, "new", "awaiting_customer", unavailable_item_ids=missing,
                     prep_minutes=prep_minutes)
    if row is None:
        raise HTTPException(409, "This order has already changed. Refresh and check it.")
    names = ", ".join(line["name"] for line in lines if line["item_id"] in missing)
    await _push_customer(row, "Something is unavailable",
                         f"{names} ran out. Open LocalGO within 5 minutes to continue or cancel.")
    return row


async def _alert_localgo(order: dict[str, Any]) -> None:
    message = f"{order['restaurant_name']} has not answered {order['order_number']}. Phone them now."
    print(f"[restaurant] ALERT {message}")
    for user_id in config.ALERT_USER_IDS:
        try:
            await send_user_push(user_id, "Restaurant not answering", message, {"orderId": order["id"]})
        except Exception as exc:  # noqa: BLE001
            print(f"[restaurant] alert push failed: {exc}")


async def _recover(order: dict[str, Any]) -> None:
    """A restart or lost reply left an order claimed. Settle it from Stripe."""
    status = None
    if order.get("payment_intent_id") and config.STRIPE_CONFIGURED:
        stripe.api_key = config.STRIPE_SECRET_KEY
        status = _intent_status(order["payment_intent_id"])
        if status is None:
            return
    asked = order.get("unavailable_item_ids") or []
    if status == "succeeded" and order.get("payment_state") == "held":
        await move(order["id"], "processing", "preparing", payment_state="charged",
                   **(_without(order, asked) if asked else {}))
    elif status == "canceled":
        await move(order["id"], "processing", "cancelled", payment_state="released",
                   cancel_reason=order.get("cancel_reason") or "Order cancelled")
    else:
        # Back to whoever still has to answer.
        await move(order["id"], "processing", "awaiting_customer" if asked else "new")


async def sweep() -> None:
    """Apply the time limits. Safe to run repeatedly and alongside requests."""
    res = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"restaurant_status": "in.(new,awaiting_customer,processing)", "select": "*", "limit": "200"},
    )
    if res.status_code != 200:
        return
    for order in res.json():
        since = parse_time(order.get("restaurant_status_at")) or parse_time(order.get("created_at"))
        if since is None:
            continue
        age, status = now() - since, order["restaurant_status"]
        try:
            if status == "new" and age >= ACCEPT_WINDOW:
                await cancel(order["id"], "new", "The restaurant did not answer")
            elif status == "new" and age >= ALERT_AFTER and not order.get("restaurant_alerted_at"):
                patched = await client.patch(
                    f"{REST_URL}/orders", headers=headers(service=True, prefer="return=representation"),
                    params={"id": f"eq.{order['id']}", "restaurant_alerted_at": "is.null"},
                    json={"restaurant_alerted_at": now().isoformat()})
                if patched.status_code == 200 and patched.json():
                    await _alert_localgo(order)
            elif status == "awaiting_customer" and age >= CUSTOMER_WINDOW:
                await cancel(order["id"], "awaiting_customer", "We did not hear back about the missing item")
            elif status == "processing" and age >= STUCK_AFTER:
                await _recover(order)
        except HTTPException as exc:
            print(f"[restaurant] sweep order={order['id']}: {exc.detail}")


async def run_sweeper(interval: float = 30) -> None:
    while True:
        try:
            if config.SUPABASE_SERVICE_ROLE_KEY:
                await sweep()
        except Exception as exc:  # noqa: BLE001 - the loop must survive
            print(f"[restaurant] sweep failed: {type(exc).__name__}: {exc}")
        await asyncio.sleep(interval)

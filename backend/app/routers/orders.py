"""Order dispatch + driver feed — the FastAPI home of what used to be
client-side TypeScript backend logic (the consumer's `dispatch.ts` insert and
the driver's `useOrderFeed.ts` fetch/claim/status writes).

Consumer side: POST /orders validates the delivery location server-side (the
same rule the app enforces at checkout — no order without a real, geocoded
dropoff), computes the dispatch economics, and inserts the row with the anon
key. NOTE: the insert deliberately never chains a RETURNING/select — the anon
role has INSERT but no SELECT on `orders`, and PostgREST would reject the
whole statement (42501) otherwise; ids are generated here instead.

Driver side: every endpoint forwards the driver's Supabase Auth JWT to
PostgREST. Security-definer database functions validate approval, assignment,
transitions, and proof photos while atomically updating the shared order.
"""

import math
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Literal

import stripe
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from .. import config, pricing
from ..mailer import customer_email, send_delivery_progress_email, send_pickup_photo_email
from ..postgrest import REST_URL, client, headers
from .notify import NotifyBody, send_notification
from ..auth import require_customer
from ..cart.checkout import CheckoutRepository
from ..cart.models import CartError
from ..cart.payment_binding import verify_intent
from .merchants import published_restaurant_identity
from ..restaurant_flow import tablet_settings

router = APIRouter()

DRIVER_BASE_PAY_CENTS = 500
MERCHANTS = {"al-taib": ("Al Taib", "2125 Guy St, Montreal"),
             "chateau-kabab": ("Château Kabab", "2140 Rue Guy, Montreal, QC")}

round2 = lambda n: round(n * 100) / 100  # noqa: E731


async def _merchant_eta(merchant_id: str | None) -> int | None:
    """The restaurant's own delivery estimate, so every screen and alert quotes
    the same time. Best-effort: a missing estimate never blocks a paid order."""
    if not merchant_id:
        return None
    try:
        res = await client.get(
            f"{REST_URL}/localgo_merchants", headers=headers(service=True),
            params={"id": f"eq.{merchant_id}", "select": "delivery_eta_minutes", "limit": "1"},
        )
        rows = res.json() if res.status_code == 200 else []
        eta = rows[0].get("delivery_eta_minutes") if rows else None
        return eta if isinstance(eta, int) and eta > 0 else None
    except Exception as exc:  # noqa: BLE001
        print(f"[orders] merchant ETA unavailable: {exc}")
        return None


def _require_supabase() -> None:
    if not config.SUPABASE_CONFIGURED:
        raise HTTPException(503, "Supabase is not configured on the backend")


async def _require_driver(authorization: str | None) -> tuple[str, str]:
    """Returns (bearer, driver uid) for a verified, administrator-approved
    driver. Metadata on the token is never enough: the id must be listed in
    approved_drivers."""
    session = await require_customer(authorization)
    bearer, uid = session.bearer, str(session.user_id)
    response = await client.get(
        f"{REST_URL}/approved_drivers", headers=headers(bearer),
        params={"id": f"eq.{uid}", "select": "id", "limit": "1"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Driver authorization is unavailable")
    if not response.json():
        raise HTTPException(403, "An approved driver account is required")
    return bearer, uid


class OrderItem(BaseModel):
    id: str | None = Field(default=None, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    quantity: int = Field(ge=1, le=99)
    # What the customer chose or asked for on this line, e.g. bowl fillings.
    # Shown to the restaurant and driver; it never changes the price.
    note: str = Field(default="", max_length=600)


class PlaceOrderBody(BaseModel):
    id: str | None = None
    # The Stripe PaymentIntent that paid for this order. Required whenever
    # payments are configured — see _verify_payment. Optional only so demo mode
    # (no Stripe keys) keeps working exactly as before.
    payment_intent_id: str | None = None
    restaurant_name: str = Field(min_length=1, max_length=200)
    restaurant_address: str = ""
    customer_name: str = "LocalGO Customer"
    customer_id: str | None = None
    dropoff_address: str
    latitude: float
    longitude: float
    subtotal: float = Field(ge=0)
    delivery_fee: float = Field(ge=0)
    tip: float = Field(ge=0)
    total: float = Field(ge=0)
    delivery_instructions: str = Field(default="", max_length=2000)
    delivery_preference: Literal["Leave at door", "Meet at door"] | None = None
    entry_code: str = Field(default="", max_length=100)
    items: list[OrderItem] = Field(min_length=1)


def _item_label(item: OrderItem) -> str:
    """One pickup-checklist line. The note is flattened to a single line."""
    note = " ".join(item.note.split())
    return f"{item.quantity}× {item.name}" + (f" ({note})" if note else "")


def _delivery_location_problem(body: PlaceOrderBody) -> str | None:
    """Server-side twin of the app's src/lib/deliveryLocation.ts."""
    if len(body.dropoff_address.strip()) < 4:
        return "A delivery address is required to place an order."
    if not (math.isfinite(body.latitude) and math.isfinite(body.longitude)):
        return "The delivery address has no verified location."
    if body.latitude == 0 and body.longitude == 0:
        return "The delivery address has no verified location."
    if abs(body.latitude) > 90 or abs(body.longitude) > 180:
        return "The delivery address location is invalid."
    return None


@dataclass(frozen=True)
class VerifiedPayment:
    amount_dollars: float
    merchant_id: str
    items: list[OrderItem]
    quote: pricing.Quote
    held: bool = False


def _verify_payment(order_id: str, body: PlaceOrderBody, customer_id: str | None = None) -> VerifiedPayment | None:
    """Confirm payment and return its charged total and catalog merchant.

    Returns the amount Stripe really captured — deliberately NOT `body.total`,
    which is client-controlled. Returns None when Stripe isn't
    configured at all, which leaves demo mode behaving as it always has.

    Raises rather than returns on every failure: an unpaid order must not reach
    the driver feed.
    """
    if not config.STRIPE_CONFIGURED:
        return None

    if not customer_id:
        raise HTTPException(401, "A signed-in customer is required for paid orders.")

    if not body.payment_intent_id:
        raise HTTPException(402, "This order has no payment attached.")

    stripe.api_key = config.STRIPE_SECRET_KEY
    try:
        intent = stripe.PaymentIntent.retrieve(body.payment_intent_id)
    except stripe.StripeError as exc:
        print(f"[orders] intent lookup failed: {type(exc).__name__}: {exc}")
        raise HTTPException(402, "That payment could not be verified.") from None

    held = intent.status == "requires_capture"
    if intent.status != "succeeded" and not held:
        raise HTTPException(402, f"That payment did not complete (status: {intent.status}).")

    # Binds one intent to one order. Without this, a single successful charge
    # could be replayed to create unlimited orders.
    #
    # NOTE: intent.metadata is a StripeObject, NOT a dict — calling .get() on it
    # raises AttributeError rather than returning None, which would turn every
    # real payment into a 500. Convert before touching it.
    raw_metadata = intent.metadata
    if raw_metadata is None:
        metadata: dict[str, Any] = {}
    elif isinstance(raw_metadata, dict):
        metadata = raw_metadata
    else:
        metadata = raw_metadata.to_dict()

    if held and metadata.get("capture") != "manual":
        raise HTTPException(402, "That payment did not complete.")

    if metadata.get("app") == "localgo-server-cart":
        raise HTTPException(503, "Server-cart payments must be reconciled with server cart checkout enabled.")

    if metadata.get("order_id") != order_id:
        raise HTTPException(402, "That payment belongs to a different order.")
    if metadata.get("customer_id") != customer_id:
        raise HTTPException(402, "That payment belongs to a different customer.")
    if not metadata.get("cart_fingerprint"):
        raise HTTPException(409, "This older payment cannot verify its items. Contact support with the payment ID.")
    if any(not item.id for item in body.items):
        raise HTTPException(409, "This checkout cannot verify its items. Start a new checkout.")
    item_keys = [(str(item.id), item.quantity) for item in body.items]
    if pricing.cart_fingerprint(item_keys) != metadata["cart_fingerprint"]:
        raise HTTPException(409, "The cart changed after payment. Contact support with the payment ID.")
    try:
        tip_cents = int(metadata["tip_cents"])
        quote = pricing.quote(item_keys, tip_cents)
        merchant_id = pricing.merchant_for_items([item_id for item_id, _ in item_keys])
    except (KeyError, ValueError, pricing.PricingError):
        raise HTTPException(409, "This payment cannot be matched to the current menu.") from None
    if (metadata.get("merchant_id") != merchant_id or
            metadata.get("total_cents") != str(quote.total_cents) or
            intent.amount != quote.total_cents or intent.currency.lower() != pricing.CURRENCY):
        raise HTTPException(409, "The payment does not match this order.")
    return VerifiedPayment(
        amount_dollars=round2(intent.amount / 100),
        merchant_id=merchant_id,
        items=[OrderItem(id=line.item_id, name=line.name, quantity=line.quantity)
               for line in quote.lines],
        quote=quote,
        held=held,
    )


@router.post("/orders")
async def place_order(body: PlaceOrderBody, authorization: str | None = Header(default=None)):
    _require_supabase()
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Order publishing is not configured on the backend")

    problem = _delivery_location_problem(body)
    if problem:
        raise HTTPException(422, problem)
    if not config.STRIPE_CONFIGURED and not config.DEMO_ORDERS_ENABLED:
        raise HTTPException(503, "Order publishing requires configured payments")

    order_id = body.id or str(uuid.uuid4())

    # Money gate. Runs before anything is written, so a failed or forged
    # payment never produces a row the drivers can see.
    checkout = None
    checkout_repository = None
    held = False
    priced_quote: pricing.Quote | None = None
    # Item names and prices are replaced by the verified quote below; the
    # customer's notes are carried across by product id.
    notes = {item.id: item.note for item in body.items if item.id and item.note.strip()}
    if config.SERVER_CART_ENABLED:
        if not config.STRIPE_CONFIGURED or not body.id or not body.payment_intent_id:
            raise HTTPException(503, "Signed-in server-cart checkout requires a verified payment and stable order ID.")
        customer = await require_customer(authorization)
        checkout_repository = CheckoutRepository()
        try:
            checkout = await checkout_repository.get(customer.user_id, uuid.UUID(order_id))
        except ValueError:
            raise HTTPException(422, "order id must be a UUID") from None
        except CartError as exc:
            raise HTTPException(exc.status, {"code": exc.code, "message": exc.message}) from None
        if checkout.payment_intent_id != body.payment_intent_id or checkout.status not in ("pending", "consumed"):
            raise HTTPException(409, "This payment is not attached to an active checkout.")
        stripe.api_key = config.STRIPE_SECRET_KEY
        try:
            intent = stripe.PaymentIntent.retrieve(body.payment_intent_id)
        except stripe.StripeError:
            raise HTTPException(502, "Could not verify checkout payment.") from None
        verify_intent(intent, checkout, paid=True)
        quote = checkout.priced()
        priced_quote = quote
        merchant = await published_restaurant_identity(checkout.cart.merchant_id)
        body = body.model_copy(update={"customer_id": str(customer.user_id),
            "restaurant_name": merchant[0], "restaurant_address": merchant[1],
            "items": [OrderItem(id=line.item_id, name=line.name, quantity=line.quantity,
                                note=notes.get(line.item_id, "")) for line in quote.lines]})
        charged_total = quote.total_cents / 100
        merchant_id = checkout.cart.merchant_id
    else:
        customer = await require_customer(authorization) if config.STRIPE_CONFIGURED else None
        verified_payment = _verify_payment(order_id, body, str(customer.user_id) if customer else None)
        priced_quote = verified_payment.quote if verified_payment else None
        held = bool(verified_payment and verified_payment.held)
        charged_total = verified_payment.amount_dollars if verified_payment else None
        merchant_id = verified_payment.merchant_id if verified_payment else None
        # A client cannot relabel a paid cart as another restaurant. Merchant
        # identity is stamped on the PaymentIntent by our pricing catalog.
        if verified_payment and merchant_id in MERCHANTS:
            name, address = MERCHANTS[merchant_id]
            body = body.model_copy(update={"restaurant_name": name,
                                           "restaurant_address": address,
                                           "customer_id": str(customer.user_id),
                                           "items": [item.model_copy(update={"note": notes.get(item.id, "")})
                                                     for item in verified_payment.items]})

    order_number = f"#LG-{str(int(time.time() * 1000))[-4:]}"

    row: dict[str, Any] = {
        "id": order_id,
        "order_number": order_number,
        "restaurant_name": body.restaurant_name,
        "merchant_id": merchant_id,
        "restaurant_address": body.restaurant_address,
        "customer_name": body.customer_name,
        "customer_id": body.customer_id,
        "payment_intent_id": body.payment_intent_id,
        "dropoff_address": body.dropoff_address.strip(),
        "item_count": sum(i.quantity for i in body.items),
        # What Stripe actually took, when there was a charge. body.total is
        # only a fallback for demo mode.
        "order_total": charged_total if charged_total is not None else round2(body.total),
        "items_subtotal_cents": priced_quote.subtotal_cents if priced_quote else None,
        "delivery_fee_cents": priced_quote.delivery_fee_cents if priced_quote else None,
        "tip_cents": priced_quote.tip_cents if priced_quote else None,
        "receipt_lines": [{"item_id": line.item_id, "name": line.name,
                           "quantity": line.quantity,
                           "unit_price_cents": line.unit_price_cents,
                           "line_total_cents": line.line_total_cents}
                          for line in priced_quote.lines] if priced_quote else None,
        # Routing distance is unknown until the merchant and destination are
        # geocoded on the server. Never show a fixed estimate as real distance.
        "distance_km": None,
        "eta_minutes": await _merchant_eta(merchant_id),
        "dropoff_latitude": body.latitude,
        "dropoff_longitude": body.longitude,
        "delivery_instructions": body.delivery_instructions.strip(),
        "delivery_preference": body.delivery_preference,
        "entry_code": body.entry_code.strip(),
        "driver_pay_cents": DRIVER_BASE_PAY_CENTS + priced_quote.tip_cents if priced_quote else None,
        "driver_tip_cents": priced_quote.tip_cents if priced_quote else 0,
        "status": "available",
        "items": [_item_label(i) for i in body.items],
    }

    # A restaurant on a tablet must accept before any driver sees the order.
    on_tablet = bool((await tablet_settings(merchant_id)).get("uses_tablet"))
    if on_tablet or held:
        row["restaurant_status"] = "new"
        row["restaurant_status_at"] = datetime.now(timezone.utc).isoformat()
        row["payment_state"] = "held" if held else ("charged" if priced_quote else None)

    res = await client.post(
        f"{REST_URL}/orders",
        headers=headers(service=True, prefer="return=minimal"),
        json=row,
    )
    if res.status_code == 409:
        # Primary-key collision on the client-generated id: this exact order was
        # already published. The app retries dispatch after a successful charge
        # (see placeOrder), so treat a replay as success rather than telling a
        # paid customer their order failed.
        #
        # No order_number: the row already has one from the first attempt, and
        # the anon role can't read it back (see the module docstring). The app
        # picks it up on its next status sync.
        if checkout is not None:
            try:
                await checkout_repository.update(checkout, "consume", payment_id=body.payment_intent_id)
            except CartError as exc:
                raise HTTPException(exc.status, {"code": exc.code, "message": exc.message}) from None
        print(f"[orders] duplicate publish ignored for {order_id}")
        return {"id": order_id, "duplicate": True}
    if res.status_code not in (200, 201):
        print(f"[orders] insert failed {res.status_code} {res.text[:300]}")
        raise HTTPException(502, "Could not publish the order to dispatch")

    if checkout is not None:
        try:
            await checkout_repository.update(checkout, "consume", payment_id=body.payment_intent_id)
        except CartError as exc:
            raise HTTPException(exc.status, {"code": exc.code, "message": exc.message}) from None

    # Alert the drivers — best-effort, never fails the order. With a tablet
    # they are alerted when the restaurant accepts.
    if "restaurant_status" in row:
        return {"id": order_id, "order_number": order_number}
    try:
        await send_notification(NotifyBody(orderId=order_id, kind="new_order"))
    except Exception as exc:  # noqa: BLE001
        print(f"[orders] new_order notify failed: {exc}")

    # order_number is returned so the app can show the customer the same
    # reference the drivers and every push notification use.
    return {"id": order_id, "order_number": order_number}


@router.get("/v1/orders/mine")
async def customer_order_history(authorization: str | None = Header(default=None)):
    """Restore the signed-in customer's paid receipts on another device."""
    _require_supabase()
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Order history is not configured")
    customer = await require_customer(authorization)
    response = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"customer_id": f"eq.{customer.user_id}",
                "payment_intent_id": "not.is.null",
                "select": "id,order_number,merchant_id,restaurant_name,created_at,delivery_status,accepted_at,pickup_photo_url,dropoff_photo_url,dropoff_address,items,receipt_lines,items_subtotal_cents,delivery_fee_cents,tip_cents,order_total,payment_intent_id",
                "order": "created_at.desc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load order history")
    return {"orders": response.json()}


def _map_row(row: dict[str, Any], overlay: dict[str, Any] | None) -> dict[str, Any]:
    """snake_case DB row -> the driver app's camelCase DeliveryOrder."""
    return {
        "id": row["id"],
        "orderNumber": row["order_number"],
        "restaurantName": row["restaurant_name"],
        "restaurantAddress": row["restaurant_address"],
        "customerName": row["customer_name"],
        "dropoffAddress": row["dropoff_address"],
        "itemCount": row["item_count"],
        "orderTotal": float(row["order_total"]),
        "distanceKm": float(row["distance_km"]) if row.get("distance_km") is not None
                      and float(row["distance_km"]) > 0 else None,
        "dropoffLatitude": row.get("dropoff_latitude"),
        "dropoffLongitude": row.get("dropoff_longitude"),
        "deliveryInstructions": row.get("delivery_instructions") or "",
        "deliveryPreference": row.get("delivery_preference"),
        "entryCode": row.get("entry_code") or "",
        "pickupNotes": row.get("pickup_notes") or "",
        "guaranteedPayCents": row.get("driver_pay_cents"),
        "tipCents": row.get("driver_tip_cents") or 0,
        "acceptedAt": row.get("accepted_at"),
        "deliveredAt": row.get("delivered_at"),
        # A claimed order's shared status is authoritative; the overlay only
        # decides what an unclaimed order looks like to this driver.
        "status": (row.get("delivery_status") or (overlay["status"] if overlay else "accepted"))
        if row.get("accepted_by") else (overlay["status"] if overlay else "available"),
        "statusUpdatedAt": overlay["updated_at"] if overlay else None,
        "acceptedBy": row.get("accepted_by"),
        "customerId": row.get("customer_id"),
        "createdAt": row["created_at"],
        "items": row.get("items") or [],
        "restaurantStatus": row.get("restaurant_status"),
        "readyAt": row.get("restaurant_status_at") if row.get("restaurant_status") == "ready" else None,
        "prepMinutes": row.get("prep_minutes"),
    }


@router.get("/orders/feed")
async def order_feed(authorization: str | None = Header(default=None)):
    _require_supabase()
    bearer, driver_id = await _require_driver(authorization)
    auth = headers(bearer)

    orders_res = await client.get(
        f"{REST_URL}/orders",
        headers=auth,
        params={
            "select": "*",
            # Only unclaimed orders plus the ones this driver claimed.
            "or": f"(accepted_by.is.null,accepted_by.eq.{driver_id})",
            "order": "created_at.desc",
            "limit": "100",
        },
    )
    if orders_res.status_code != 200:
        print(f"[orders] feed fetch failed {orders_res.status_code} {orders_res.text[:300]}")
        raise HTTPException(502, "Could not fetch the order feed")

    overlay_res = await client.get(
        f"{REST_URL}/driver_orders",
        headers=auth,
        params={"select": "order_id,status,updated_at", "driver_id": f"eq.{driver_id}"},
    )
    if overlay_res.status_code != 200:
        raise HTTPException(502, "Could not fetch your delivery progress")
    overlay_rows = overlay_res.json()
    overlay = {r["order_id"]: r for r in overlay_rows}

    # Drivers only see an order once the restaurant has accepted it.
    return {"orders": [_map_row(r, overlay.get(r["id"])) for r in orders_res.json()
                       if r.get("restaurant_status") in (None, "preparing", "ready")]}


@router.post("/orders/{order_id}/accept")
async def accept_order(order_id: uuid.UUID, authorization: str | None = Header(default=None)):
    """Atomic claim: stamps accepted_by only while the order is unclaimed.
    Losing the race returns 409 so the app can drop the card locally."""
    _require_supabase()
    order_id = str(order_id)
    bearer, _ = await _require_driver(authorization)
    res = await client.post(
        f"{REST_URL}/rpc/driver_accept_offer",
        headers=headers(bearer),
        json={"p_order_id": order_id},
    )
    if res.status_code != 200:
        print(f"[orders] claim failed {res.status_code} {res.text[:300]}")
        raise HTTPException(502, "Could not claim the order")
    claim = res.json()
    if not claim:
        raise HTTPException(409, "Order unavailable or driver has an active delivery")

    # Let the customer know — unlocks their "Chat with driver" button.
    try:
        await send_notification(NotifyBody(orderId=order_id, kind="order_accepted"))
    except Exception as exc:  # noqa: BLE001
        print(f"[orders] order_accepted notify failed: {exc}")

    return {"ok": True, "acceptedAt": claim.get("acceptedAt")}


class StatusBody(BaseModel):
    status: Literal["accepted", "picked_up", "nearby", "arrived", "delivered", "declined"]
    # Proof photo URL (order-photos bucket): the order at pickup, or dropped at
    # the customer's location. Optional so the statuses without a camera step
    # ('accepted'/'nearby'/'arrived'/'declined') can omit it.
    photo_url: str | None = Field(default=None, max_length=2048)
    verified_items: list[int] | None = Field(default=None, max_length=100)


# Which customer-facing push fires for each driver status change. Membership in
# this map is also what marks a status as customer-visible: those are exactly
# the ones mirrored onto the shared orders row. 'declined' is deliberately
# absent — a driver passing on an order is private to that driver, and the
# order simply stays available to everyone else.
_STATUS_NOTIFY = {
    "picked_up": "order_picked_up",
    "nearby": "order_nearby",
    "arrived": "order_arrived",
    "delivered": "order_delivered",
}

async def _email_progress(order_id: str, status: str) -> None:
    """Mail the customer the pickup, approach, or delivery progress.

    Runs only at pickup, and only with both mail and the service-role key
    configured. Reads the order back with the service role because the photo URL
    was written a moment ago by the mirror and the customer's address lives in
    Auth, not in any table we can join.
    """
    if not config.EMAIL_CONFIGURED or not config.SUPABASE_SERVICE_ROLE_KEY:
        return

    res = await client.get(
        f"{REST_URL}/orders",
        headers=headers(service=True),
        params={
            "id": f"eq.{order_id}",
            "select": "id,order_number,restaurant_name,customer_id,eta_minutes,pickup_photo_url,dropoff_photo_url",
            "limit": "1",
        },
    )
    rows = res.json() if res.status_code == 200 else []
    if not rows:
        print(f"[orders] progress email skipped: order {order_id} not readable")
        return
    order = rows[0]
    if not order.get("customer_id"):
        return

    to_email = await customer_email(order["customer_id"])
    if not to_email:
        print(f"[orders] progress email skipped: no address for order {order_id}")
        return

    if status == "picked_up":
        await send_pickup_photo_email(to_email, order, order.get("pickup_photo_url"))
    else:
        await send_delivery_progress_email(
            to_email, order, status,
            order.get("dropoff_photo_url") if status == "delivered" else None,
        )


@router.post("/orders/{order_id}/status")
async def update_status(
    order_id: uuid.UUID,
    body: StatusBody,
    authorization: str | None = Header(default=None),
):
    """Everything except the accept-claim (decline / picked_up / nearby /
    arrived / delivered). The database function atomically updates the driver
    overlay and customer-visible order after validating the transition.

    The four customer-visible milestones are one narrative — 'picked up' →
    'almost there' → 'here' → 'delivered' — so they all take the same path;
    only 'declined' stays private to the driver."""
    _require_supabase()
    order_id = str(order_id)
    bearer, _ = await _require_driver(authorization)
    if body.status == "declined":
        res = await client.post(
            f"{REST_URL}/rpc/driver_decline_offer",
            headers=headers(bearer),
            json={"p_order_id": order_id},
        )
        if res.status_code != 200 or not res.json():
            raise HTTPException(409, "This delivery is no longer available")
        return {"ok": True}

    res = await client.post(
        f"{REST_URL}/rpc/driver_update_status",
        headers=headers(bearer),
        json={"p_order_id": order_id, "p_status": body.status,
              "p_photo_url": body.photo_url, "p_verified_items": body.verified_items},
    )
    if res.status_code != 200:
        print(f"[orders] progress failed {res.status_code} {res.text[:300]}")
        try:
            error = res.json()
        except ValueError:
            error = {}
        code = error.get("code") if isinstance(error, dict) else None
        if code == "42501":
            raise HTTPException(403, "Only the assigned approved driver can update this order")
        if code == "22023":
            raise HTTPException(422, "Check the delivery stage, tick every pickup item, and add the photo.")
        raise HTTPException(502, "Delivery progress was not saved")
    result = res.json()

    kind = _STATUS_NOTIFY.get(body.status)
    if kind and result.get("changed"):
        try:
            await send_notification(NotifyBody(orderId=order_id, kind=kind))  # type: ignore[arg-type]
        except Exception as exc:  # noqa: BLE001
            print(f"[orders] {kind} notify failed: {exc}")

        # Milestones also mail the customer. Runs after the database commit,
        # so the URL is already on the row, and is best-effort
        # for the same reason the push is: a mail relay being down must never
        # leave a driver unable to advance a delivery they've already made.
        if body.status in ("picked_up", "nearby", "delivered"):
            try:
                await _email_progress(order_id, body.status)
            except Exception as exc:  # noqa: BLE001
                print(f"[orders] progress email failed: {exc}")

    return {"ok": True, "updatedAt": result.get("updatedAt")}


@router.get("/orders/history")
async def order_history(
    scope: Literal["today", "all"] = "all",
    authorization: str | None = Header(default=None),
):
    """Every delivery this driver has completed — today's, or all time.

    Reads `driver_orders` with the driver's OWN token: its self-only RLS
    policies are what scope the result to this driver. Deliberately not filtered
    by the unverified `sub` from the JWT (see postgrest.jwt_sub) — that would be
    forgeable, and this endpoint returns customer names and addresses.

    The `orders(...)` embed relies on the driver_orders → orders foreign key.
    """
    _require_supabase()
    bearer, _ = await _require_driver(authorization)

    params: dict[str, str] = {
        "select": "order_id,status,updated_at,orders(*)",
        "status": "eq.delivered",
        "order": "updated_at.desc",
        "limit": "500",
    }
    if scope == "today":
        # Local midnight would need the driver's timezone, which the backend
        # doesn't know; the app re-filters to the device's own day boundary.
        start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        params["updated_at"] = f"gte.{start.isoformat()}"

    res = await client.get(f"{REST_URL}/driver_orders", headers=headers(bearer), params=params)
    if res.status_code != 200:
        print(f"[orders] history fetch failed {res.status_code} {res.text[:300]}")
        raise HTTPException(502, "Could not fetch your delivery history")

    deliveries = []
    for row in res.json():
        order = row.get("orders")
        if not order:
            # The order row was deleted (or is unreadable) — skip rather than
            # emit a half-empty card.
            continue
        mapped = _map_row(order, {"status": row["status"], "updated_at": row["updated_at"]})
        mapped["deliveredAt"] = row["updated_at"]
        deliveries.append(mapped)

    return {"orders": deliveries}


@router.get('/v1/driver/tips')
async def driver_recorded_tips(authorization: str | None = Header(default=None)):
    """Recorded paid tips on this driver's delivered, non-refunded orders.

    driver_orders is read with the caller's JWT so its self-only RLS establishes
    ownership. This is a tip record, not a payout or total earnings statement.
    """
    _require_supabase()
    bearer, _ = await _require_driver(authorization)
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, 'Tip records are unavailable.')
    rows = []
    for offset in range(0, 50000, 500):
        response = await client.get(f'{REST_URL}/driver_orders', headers=headers(bearer),
            params={'select': 'order_id,updated_at,orders(id,order_number,tip_cents,payment_intent_id,delivery_status)',
                    'status': 'eq.delivered', 'order': 'updated_at.desc',
                    'limit': '500', 'offset': str(offset)})
        if response.status_code != 200:
            raise HTTPException(503, 'Could not load delivered tip records.')
        batch = response.json()
        rows.extend(batch)
        if len(batch) < 500:
            break
    else:
        raise HTTPException(503, 'Tip history is too large to summarize.')
    ids = [row['order_id'] for row in rows if row.get('orders')]
    withheld = set()
    for start in range(0, len(ids), 100):
        refunds = await client.get(f'{REST_URL}/localgo_support_refunds',
            headers=headers(service=True),
            params={'order_id': f"in.({','.join(ids[start:start + 100])})",
                    'status': 'in.(pending,succeeded)', 'select': 'order_id'})
        if refunds.status_code != 200:
            raise HTTPException(503, 'Could not verify tip refund status.')
        withheld.update(row['order_id'] for row in refunds.json())
    entries = []
    unverified = 0
    for row in rows:
        order = row.get('orders')
        if not order or order.get('payment_intent_id') is None or order.get('tip_cents') is None:
            unverified += 1
            continue
        if order.get('delivery_status') != 'delivered' or row['order_id'] in withheld:
            continue
        entries.append({'order_id': row['order_id'], 'order_number': order['order_number'],
                        'delivered_at': row['updated_at'], 'tip_cents': int(order['tip_cents'])})
    return {'currency': 'CAD', 'total_tip_cents': sum(row['tip_cents'] for row in entries),
            'delivered_orders': len(entries), 'unverified_orders': unverified,
            'withheld_refunds': len(withheld), 'tips': entries}

"""Push notification dispatcher — the FastAPI port of the old `notify-push`
Supabase edge function. Recipients are ALWAYS derived server-side from the
`orders` row (service-role key, bypasses RLS), never trusted from the client:
the caller only says WHAT happened (orderId + kind [+ senderId for messages]);
this endpoint decides WHO gets notified and fetches their device token(s)."""

from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers
from ..rate_limit import rate_limited

router = APIRouter()

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

NotifyKind = Literal[
    "new_order",
    "order_accepted",
    "order_picked_up",
    "order_nearby",
    "order_arrived",
    "order_delivered",
    "new_message",
]

# The customer-facing delivery milestones, in order. Each is a plain
# (title, body-template) pair keyed by notify kind; the template gets the order
# row's fields. Keeping them in one table makes the progression readable as a
# sequence — which is the point of it, since the customer experiences these as
# four beats of one story rather than four unrelated alerts.
_CUSTOMER_MILESTONES: dict[str, tuple[str, str]] = {
    "order_picked_up": (
        "Your order is on the way!",
        "{order_number} has been picked up and is on its way to you.",
    ),
    "order_nearby": (
        "Your driver is almost there",
        "{order_number} is a few minutes away — please be ready to collect it.",
    ),
    "order_arrived": (
        "Your driver is here!",
        "{order_number} has arrived at your drop-off spot.",
    ),
    "order_delivered": (
        "Your order has arrived!",
        "{order_number} has been delivered to your drop-off spot. Enjoy!",
    ),
}


async def send_user_push(user_id: str, title: str, message_body: str,
                         data: dict[str, str]) -> int:
    """Internal-only push for support updates; recipient comes from a DB case."""
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        return 0
    tokens_res = await client.get(
        f"{REST_URL}/push_tokens", headers=headers(service=True),
        params={"user_id": f"eq.{user_id}", "select": "token"},
    )
    if tokens_res.status_code != 200:
        return 0
    tokens = [row["token"] for row in tokens_res.json()]
    if not tokens:
        return 0
    response = await client.post(
        EXPO_PUSH_URL,
        headers={"content-type": "application/json", "accept": "application/json"},
        json=[{"to": token, "title": title, "body": message_body,
               "sound": "default", "data": data} for token in tokens],
    )
    return len(tokens) if response.status_code == 200 else 0


class NotifyBody(BaseModel):
    orderId: str = Field(min_length=1)
    kind: NotifyKind
    senderId: str | None = None
    preview: str | None = None


def _json(status: int, content: dict) -> JSONResponse:
    return JSONResponse(status_code=status, content=content)


async def send_notification(body: NotifyBody) -> JSONResponse:
    """Shared by the /notify route and the orders router (which fires
    new_order / order_accepted itself after a successful write)."""
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        return _json(503, {"error": "Service role key not configured"})

    admin = headers(service=True)

    order_res = await client.get(
        f"{REST_URL}/orders",
        headers=admin,
        params={
            "id": f"eq.{body.orderId}",
            "select": "id,order_number,order_total,item_count,customer_id,accepted_by,eta_minutes",
            "limit": "1",
        },
    )
    rows = order_res.json() if order_res.status_code == 200 else []
    if not rows:
        return _json(404, {"error": "Order not found"})
    order = rows[0]

    recipient_ids: list[str] = []
    title = ""
    message_body = ""

    if body.kind == "new_order":
        # The current driver app has no online/offline switch, so an approved
        # driver is available unless they have explicitly gone offline.
        drivers_res = await client.get(
            f"{REST_URL}/approved_drivers", headers=admin, params={"select": "id"},
        )
        offline_res = await client.get(
            f"{REST_URL}/driver_dispatch", headers=admin,
            params={"select": "driver_id", "is_online": "eq.false"},
        )
        if drivers_res.status_code != 200 or offline_res.status_code != 200:
            return _json(503, {"error": "Could not verify driver availability"})
        offline = {row["driver_id"] for row in offline_res.json()}
        recipient_ids = [row["id"] for row in drivers_res.json() if row["id"] not in offline]
        if recipient_ids:
            active_res = await client.get(
                f"{REST_URL}/orders", headers=admin,
                params={"select": "accepted_by", "accepted_by": f"in.({','.join(recipient_ids)})",
                        "delivery_status": "in.(accepted,picked_up,nearby,arrived)"},
            )
            if active_res.status_code != 200:
                return _json(503, {"error": "Could not verify driver availability"})
            busy_ids = {row["accepted_by"] for row in active_res.json()}
            recipient_ids = [uid for uid in recipient_ids if uid not in busy_ids]

        count = order["item_count"]
        title = "New order available"
        message_body = (
            f"{order['order_number']} · {count} item{'' if count == 1 else 's'}"
            f" · ${float(order['order_total']):.2f}"
        )
    elif body.kind == "order_accepted":
        if not order.get("customer_id"):
            return _json(200, {"sent": 0, "reason": "order has no customer_id"})
        recipient_ids = [order["customer_id"]]
        title = "Driver on the way to pick up your order"
        eta = order.get("eta_minutes")
        message_body = (
            f"A driver accepted {order['order_number']} and is heading to the restaurant"
            f" — arriving in about {eta} min."
            if eta
            else f"A driver accepted {order['order_number']} and is heading to the restaurant."
        )
    elif body.kind in _CUSTOMER_MILESTONES:
        if not order.get("customer_id"):
            return _json(200, {"sent": 0, "reason": "order has no customer_id"})
        recipient_ids = [order["customer_id"]]
        title, template = _CUSTOMER_MILESTONES[body.kind]
        message_body = template.format(order_number=order["order_number"])
    else:  # new_message: notify whichever participant did NOT send it.
        if not body.senderId:
            return _json(400, {"error": "senderId required for new_message"})
        if body.senderId == order.get("customer_id"):
            other = order.get("accepted_by")
        elif body.senderId == order.get("accepted_by"):
            other = order.get("customer_id")
        else:
            other = None
        if not other:
            return _json(200, {"sent": 0, "reason": "sender is not a participant"})
        recipient_ids = [other]
        title = "New message"
        message_body = (body.preview or "You have a new message.")[:120]

    if not recipient_ids:
        return _json(200, {"sent": 0})

    tokens_res = await client.get(
        f"{REST_URL}/push_tokens",
        headers=admin,
        params={
            "select": "user_id,token,platform",
            "user_id": f"in.({','.join(recipient_ids)})",
        },
    )
    token_rows = tokens_res.json() if tokens_res.status_code == 200 else []
    if not token_rows:
        return _json(200, {"sent": 0, "reason": "no registered devices"})

    messages = []
    for row in token_rows:
        message = {
            "to": row["token"],
            "title": title,
            "body": message_body,
            "sound": "default",
            "data": {"orderId": body.orderId, "kind": body.kind},
        }
        if body.kind == "new_order":
            message["priority"] = "high"
            if row.get("platform") == "android":
                # Android 8+ gets its audible sound from this dedicated channel.
                message["channelId"] = "new-orders-v1"
                message.pop("sound")
            elif row.get("platform") == "ios":
                message["sound"] = "new_order_alert.wav"
        messages.append(message)

    try:
        expo_res = await client.post(
            EXPO_PUSH_URL,
            headers={"content-type": "application/json", "accept": "application/json"},
            json=messages,
        )
    except httpx.HTTPError as exc:
        return _json(502, {"error": f"Expo push API unreachable: {exc}"})
    if expo_res.status_code != 200:
        print(f"[notify] Expo push API error {expo_res.status_code} {expo_res.text[:500]}")
        return _json(502, {"error": f"Expo push API error ({expo_res.status_code})"})

    return _json(200, {"sent": len(messages)})


@router.post("/notify")
async def notify(body: NotifyBody, session: Annotated[CustomerSession, Depends(require_customer)]):
    # Progress and new-order alerts are emitted only by the server after a
    # committed transition. The public route is for a saved chat message.
    if body.kind != "new_message":
        raise HTTPException(403, "Only chat notifications can be requested here")
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Notifications are not configured")
    uid = str(session.user_id)
    if body.senderId != uid:
        raise HTTPException(403, "The sender does not match your session")
    if rate_limited(f"notify:message:{uid}:{body.orderId}"):
        raise HTTPException(429, "Too many message notifications")

    admin = headers(service=True)
    order_res = await client.get(
        f"{REST_URL}/orders", headers=admin,
        params={"id": f"eq.{body.orderId}", "select": "customer_id,accepted_by", "limit": "1"},
    )
    if order_res.status_code != 200:
        raise HTTPException(503, "Could not verify this order")
    rows = order_res.json()
    if not rows or uid not in (rows[0].get("customer_id"), rows[0].get("accepted_by")):
        raise HTTPException(403, "You are not a participant in this order")

    # Never send caller-supplied preview text: only notify for a message that
    # this participant actually saved to the order's chat.
    since = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
    message_res = await client.get(
        f"{REST_URL}/messages", headers=admin,
        params={"order_id": f"eq.{body.orderId}", "sender_id": f"eq.{uid}",
                "created_at": f"gte.{since}", "select": "body",
                "order": "created_at.desc", "limit": "1"},
    )
    if message_res.status_code != 200:
        raise HTTPException(503, "Could not verify this message")
    messages = message_res.json()
    if not messages:
        raise HTTPException(409, "Send a message before notifying the recipient")
    return await send_notification(NotifyBody(
        orderId=body.orderId, kind="new_message", senderId=uid,
        preview=messages[0].get("body") or "You have a new message.",
    ))

"""Private support cases scoped to the verified customer identity."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

import stripe
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers
from .notify import send_user_push

router = APIRouter(prefix="/v1/support", tags=["support"])
Customer = Annotated[CustomerSession, Depends(require_customer)]
FIELDS = "id,order_id,requester_type,category,message,status,resolution_note,created_at,updated_at"
STAFF_FIELDS = f"{FIELDS},customer_id"


async def _with_refunds(rows: list[dict]) -> list[dict]:
    if not rows:
        return rows
    response = await client.get(
        f"{REST_URL}/localgo_support_refunds", headers=headers(service=True),
        params={"case_id": f"in.({','.join(row['id'] for row in rows)})",
                "select": "case_id,status,amount_cents"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load refund status")
    by_case = {row["case_id"]: row for row in response.json()}
    return [{**row, "refund": ({"status": by_case[row["id"]]["status"],
                                "amount_cents": by_case[row["id"]]["amount_cents"]}
                               if row["id"] in by_case else None)} for row in rows]


async def _with_paid_order_amounts(rows: list[dict]) -> list[dict]:
    order_ids = {row["order_id"] for row in rows if row.get("order_id")}
    if not order_ids:
        return rows
    response = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"id": f"in.({','.join(sorted(order_ids))})",
                "payment_intent_id": "not.is.null", "select": "id,order_total"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load paid order amounts")
    cents = {row["id"]: int(Decimal(str(row["order_total"])) * 100)
             for row in response.json()}
    return [{**row, "refundable_amount_cents": cents.get(row.get("order_id"))}
            for row in rows]


def require_staff(customer: Customer) -> CustomerSession:
    if customer.app_metadata.get("localgo_role") not in ("support", "admin"):
        raise HTTPException(403, "Support staff access required")
    return customer


Staff = Annotated[CustomerSession, Depends(require_staff)]


def _ready() -> None:
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Support cases are not configured")


class CaseInput(BaseModel):
    order_id: UUID | None = None
    category: Literal["delivery", "missing_item", "payment", "other"]
    message: str = Field(min_length=10, max_length=2000)

    @field_validator("message")
    @classmethod
    def nonblank_message(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 10:
            raise ValueError("Describe the problem in at least 10 characters")
        return value


@router.get("/cases")
async def list_cases(customer: Customer):
    _ready()
    response = await client.get(
        f"{REST_URL}/localgo_support_cases", headers=headers(service=True),
        params={"customer_id": f"eq.{customer.user_id}", "requester_type": "eq.customer", "select": FIELDS,
                "order": "created_at.desc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load support cases")
    return {"cases": await _with_refunds(response.json())}


@router.post("/cases", status_code=201)
async def create_case(body: CaseInput, customer: Customer):
    _ready()
    if body.order_id:
        order = await client.get(
            f"{REST_URL}/orders", headers=headers(service=True),
            params={"id": f"eq.{body.order_id}", "customer_id": f"eq.{customer.user_id}",
                    "select": "id", "limit": "1"},
        )
        if order.status_code != 200:
            raise HTTPException(503, "Could not verify this order")
        if not order.json():
            raise HTTPException(404, "Order not found")
    response = await client.post(
        f"{REST_URL}/localgo_support_cases",
        headers=headers(service=True, prefer="return=representation"),
        params={"select": FIELDS},
        json={"customer_id": str(customer.user_id),
              "requester_type": "customer",
              "order_id": str(body.order_id) if body.order_id else None,
              "category": body.category, "message": body.message},
    )
    if response.status_code not in (200, 201) or not response.json():
        raise HTTPException(503, "Could not save the support case")
    return response.json()[0]


async def require_driver(customer: Customer) -> CustomerSession:
    _ready()
    response = await client.get(
        f"{REST_URL}/drivers", headers=headers(service=True),
        params={"id": f"eq.{customer.user_id}", "select": "id", "limit": "1"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not verify driver account")
    if not response.json():
        raise HTTPException(403, "Driver account required")
    return customer


Driver = Annotated[CustomerSession, Depends(require_driver)]


@router.get("/driver/cases")
async def driver_cases(driver: Driver):
    response = await client.get(
        f"{REST_URL}/localgo_support_cases", headers=headers(service=True),
        params={"customer_id": f"eq.{driver.user_id}", "requester_type": "eq.driver",
                "select": FIELDS, "order": "created_at.desc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load driver support cases")
    return {"cases": response.json()}


@router.post("/driver/cases", status_code=201)
async def create_driver_case(body: CaseInput, driver: Driver):
    if body.order_id:
        order = await client.get(
            f"{REST_URL}/orders", headers=headers(service=True),
            params={"id": f"eq.{body.order_id}", "accepted_by": f"eq.{driver.user_id}",
                    "select": "id", "limit": "1"},
        )
        if order.status_code != 200:
            raise HTTPException(503, "Could not verify delivery")
        if not order.json():
            raise HTTPException(404, "Delivery not found")
    response = await client.post(
        f"{REST_URL}/localgo_support_cases",
        headers=headers(service=True, prefer="return=representation"),
        params={"select": FIELDS},
        json={"customer_id": str(driver.user_id), "requester_type": "driver",
              "order_id": str(body.order_id) if body.order_id else None,
              "category": body.category, "message": body.message},
    )
    if response.status_code not in (200, 201) or not response.json():
        raise HTTPException(503, "Could not save driver support case")
    return response.json()[0]


class TransitionInput(BaseModel):
    status: Literal["in_review", "resolved"]
    note: str | None = Field(default=None, max_length=2000)


@router.get("/staff/me")
async def staff_me(staff: Staff):
    return {"role": staff.app_metadata["localgo_role"]}


@router.get("/staff/stalled-deliveries")
async def stalled_deliveries(_staff: Staff):
    """Paid orders waiting two hours for a driver or pickup confirmation."""
    _ready()
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    available = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"payment_intent_id": "not.is.null", "delivery_status": "eq.available",
                "accepted_by": "is.null", "created_at": f"lte.{cutoff}",
                "select": "id,order_number,merchant_id,created_at,delivery_status,accepted_at,accepted_by",
                "order": "created_at.asc", "limit": "100"},
    )
    accepted = await client.get(
        f"{REST_URL}/orders", headers=headers(service=True),
        params={"payment_intent_id": "not.is.null", "delivery_status": "eq.accepted",
                "accepted_at": f"lte.{cutoff}",
                "select": "id,order_number,merchant_id,created_at,delivery_status,accepted_at,accepted_by",
                "order": "accepted_at.asc", "limit": "100"},
    )
    if available.status_code != 200 or accepted.status_code != 200:
        raise HTTPException(503, "Could not load stalled deliveries")
    return {"deliveries": sorted(available.json() + accepted.json(),
                                 key=lambda row: row["accepted_at"] or row["created_at"])}


@router.get("/staff/cases")
async def staff_cases(staff: Staff, status: Literal["open", "in_review", "resolved"] | None = None):
    _ready()
    params = {"select": STAFF_FIELDS, "order": "created_at.desc", "limit": "100"}
    if status:
        params["status"] = f"eq.{status}"
    response = await client.get(f"{REST_URL}/localgo_support_cases",
                                headers=headers(service=True), params=params)
    if response.status_code != 200:
        raise HTTPException(503, "Could not load staff cases")
    return {"cases": await _with_paid_order_amounts(await _with_refunds(response.json()))}


@router.post("/staff/cases/{case_id}/transition")
async def staff_transition(case_id: UUID, body: TransitionInput, staff: Staff):
    _ready()
    response = await client.post(
        f"{REST_URL}/rpc/localgo_support_transition",
        headers=headers(service=True),
        json={"p_case_id": str(case_id), "p_actor_id": str(staff.user_id),
              "p_status": body.status, "p_note": body.note},
    )
    if response.status_code == 400:
        raise HTTPException(409, "Invalid case transition or resolution note")
    if response.status_code not in (200, 201):
        raise HTTPException(503, "Could not update the case")
    rows = response.json()
    if not rows:
        raise HTTPException(404, "Support case not found")
    updated = rows[0]
    if updated.get("requester_type") in ("customer", "driver") and updated.get("customer_id"):
        title = "LocalGO support is reviewing your request" if body.status == "in_review" else "Your LocalGO support request is resolved"
        message = "We’re reviewing your request. Open the app to see its status." if body.status == "in_review" else "Open the app to read the resolution and any refund status."
        try:
            await send_user_push(str(updated["customer_id"]), title, message,
                                 {"kind": "support_update", "supportCaseId": str(case_id)})
        except Exception as exc:  # noqa: BLE001 — a push outage cannot undo a committed decision
            print(f"[support] case push failed: {type(exc).__name__}")
    return updated


def require_admin(staff: Staff) -> CustomerSession:
    if staff.app_metadata.get("localgo_role") != "admin":
        raise HTTPException(403, "Admin access required for refunds")
    return staff


Admin = Annotated[CustomerSession, Depends(require_admin)]


@router.post("/staff/cases/{case_id}/refund")
async def refund_case(case_id: UUID, admin: Admin):
    """Issue or reconcile one full refund. Never accept an amount or PI from the app."""
    _ready()
    if not config.STRIPE_CONFIGURED:
        raise HTTPException(503, "Refunds are not configured")
    stripe.api_key = config.STRIPE_SECRET_KEY
    claim = await client.post(
        f"{REST_URL}/rpc/localgo_support_refund_claim", headers=headers(service=True),
        json={"p_case_id": str(case_id), "p_actor_id": str(admin.user_id)},
    )
    if claim.status_code == 400:
        raise HTTPException(409, "This case is not eligible for a refund")
    if claim.status_code not in (200, 201) or not claim.json():
        raise HTTPException(503, "Could not reserve the refund")
    refund = claim.json()[0]
    if refund["status"] == "succeeded":
        return {"status": "succeeded", "amount_cents": refund["amount_cents"]}
    if refund["status"] == "failed":
        raise HTTPException(409, "Stripe marked this refund failed. Reconcile it with support.")

    try:
        if refund["stripe_refund_id"]:
            stripe_result = stripe.Refund.retrieve(refund["stripe_refund_id"])
            if stripe_result.amount != refund["amount_cents"] or stripe_result.payment_intent != refund["payment_intent_id"]:
                raise HTTPException(409, "Recorded refund does not match this order.")
        else:
            intent = stripe.PaymentIntent.retrieve(refund["payment_intent_id"])
            if intent.status != "succeeded" or intent.amount != refund["amount_cents"] or intent.currency.lower() != "cad":
                raise HTTPException(409, "Paid amount does not match the order. Refund needs manual review.")
            existing = list(stripe.Refund.list(payment_intent=intent.id, limit=100).auto_paging_iter())
            matches = [entry for entry in existing
                       if entry.amount == refund["amount_cents"]
                       and (entry.metadata or {}).get("localgo_case_id") == str(case_id)
                       and (entry.metadata or {}).get("localgo_order_id") == refund["order_id"]]
            if existing and (len(existing) != 1 or len(matches) != 1):
                raise HTTPException(409, "This payment has another refund. Manual review is required.")
            if matches:
                stripe_result = matches[0]
            else:
                created = datetime.fromisoformat(refund["created_at"].replace("Z", "+00:00"))
                if datetime.now(timezone.utc) - created > timedelta(hours=23):
                    raise HTTPException(409, "Refund reservation needs manual reconciliation.")
                stripe_result = stripe.Refund.create(
                    payment_intent=refund["payment_intent_id"],
                    amount=refund["amount_cents"],
                    metadata={"localgo_case_id": str(case_id), "localgo_order_id": refund["order_id"]},
                    idempotency_key=f"localgo-support-refund-{refund['order_id']}",
                )
    except stripe.StripeError:
        raise HTTPException(502, "Stripe refund result is uncertain. Retry this same case.") from None

    if stripe_result.status not in ("pending", "requires_action", "succeeded", "failed", "canceled"):
        raise HTTPException(502, "Unknown Stripe refund status. Reconcile this case.")
    status = "failed" if stripe_result.status in ("failed", "canceled") else (
        "succeeded" if stripe_result.status == "succeeded" else "pending")
    recorded = await client.post(
        f"{REST_URL}/rpc/localgo_support_refund_record", headers=headers(service=True),
        json={"p_refund_id": refund["id"], "p_actor_id": str(admin.user_id),
              "p_stripe_refund_id": stripe_result.id, "p_status": status},
    )
    if recorded.status_code not in (200, 201) or not recorded.json():
        raise HTTPException(503, "Stripe refund needs reconciliation; retry this same case.")
    return {"status": status, "amount_cents": refund["amount_cents"]}

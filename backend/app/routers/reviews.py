"""Delivered-order reviews. Public reads never expose customer identifiers."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers

router = APIRouter(prefix="/v1/reviews", tags=["reviews"])
Customer = Annotated[CustomerSession, Depends(require_customer)]


def _ready() -> None:
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Reviews are not configured")


class ReviewInput(BaseModel):
    order_id: UUID
    rating: int = Field(ge=1, le=5, strict=True)
    comment: str = Field(default="", max_length=1500)


@router.post("", status_code=201)
async def create_review(body: ReviewInput, customer: Customer):
    _ready()
    order_id = str(body.order_id)
    admin = headers(service=True)
    order_res = await client.get(
        f"{REST_URL}/orders", headers=admin,
        params={"id": f"eq.{order_id}",
                "select": "id,customer_id,merchant_id,delivery_status", "limit": "1"},
    )
    if order_res.status_code != 200:
        raise HTTPException(503, "Could not verify this order")
    rows = order_res.json()
    if not rows or rows[0].get("customer_id") != str(customer.user_id):
        raise HTTPException(404, "Order not found")
    order = rows[0]
    if order.get("delivery_status") != "delivered":
        raise HTTPException(409, "Review this order after delivery")
    if not order.get("merchant_id"):
        raise HTTPException(409, "This older order cannot be linked to a verified merchant")

    review_res = await client.post(
        f"{REST_URL}/localgo_reviews", headers=headers(service=True, prefer="return=minimal"),
        json={"order_id": order_id, "customer_id": str(customer.user_id),
              "merchant_id": order["merchant_id"], "rating": body.rating,
              "comment": body.comment.strip()},
    )
    if review_res.status_code == 409:
        raise HTTPException(409, "This order already has a review")
    if review_res.status_code not in (200, 201):
        raise HTTPException(503, "Could not save the review")
    return {"order_id": order_id, "merchant_id": order["merchant_id"], "rating": body.rating}


@router.get("/order/{order_id}")
async def own_review(order_id: UUID, customer: Customer):
    _ready()
    admin = headers(service=True)
    order_res = await client.get(
        f"{REST_URL}/orders", headers=admin,
        params={"id": f"eq.{order_id}",
                "select": "customer_id,merchant_id,delivery_status", "limit": "1"},
    )
    if order_res.status_code != 200:
        raise HTTPException(503, "Could not load this order")
    orders = order_res.json()
    if not orders or orders[0].get("customer_id") != str(customer.user_id):
        raise HTTPException(404, "Order not found")
    res = await client.get(
        f"{REST_URL}/localgo_reviews", headers=headers(service=True),
        params={"order_id": f"eq.{order_id}", "customer_id": f"eq.{customer.user_id}",
                "select": "rating,comment,status,created_at", "limit": "1"},
    )
    if res.status_code != 200:
        raise HTTPException(503, "Could not load the review")
    rows = res.json()
    return {"eligible": orders[0].get("delivery_status") == "delivered"
            and bool(orders[0].get("merchant_id")),
            "review": rows[0] if rows else None}


@router.get("/summaries")
async def review_summaries():
    _ready()
    res = await client.get(
        f"{REST_URL}/localgo_review_stats", headers=headers(service=True),
        params={"select": "merchant_id,review_count,average_rating", "limit": "1000"},
    )
    if res.status_code != 200:
        raise HTTPException(503, "Could not load ratings")
    return {"merchants": res.json()}


@router.get("/merchant/{merchant_id}")
async def merchant_reviews(merchant_id: str):
    _ready()
    if not merchant_id or len(merchant_id) > 80:
        raise HTTPException(422, "Invalid merchant")
    admin = headers(service=True)
    stats_res = await client.get(
        f"{REST_URL}/localgo_review_stats", headers=admin,
        params={"merchant_id": f"eq.{merchant_id}",
                "select": "review_count,average_rating", "limit": "1"},
    )
    reviews_res = await client.get(
        f"{REST_URL}/localgo_reviews", headers=admin,
        params={"merchant_id": f"eq.{merchant_id}", "status": "eq.published",
                "select": "rating,comment,created_at", "order": "created_at.desc", "limit": "50"},
    )
    if stats_res.status_code != 200 or reviews_res.status_code != 200:
        raise HTTPException(503, "Could not load reviews")
    stats = stats_res.json()
    return {"merchant_id": merchant_id,
            "review_count": stats[0]["review_count"] if stats else 0,
            "average_rating": float(stats[0]["average_rating"]) if stats else None,
            "reviews": reviews_res.json()}

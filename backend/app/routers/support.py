"""Private support cases scoped to the verified customer identity."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers

router = APIRouter(prefix="/v1/support", tags=["support"])
Customer = Annotated[CustomerSession, Depends(require_customer)]
FIELDS = "id,order_id,category,message,status,resolution_note,created_at,updated_at"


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
        params={"customer_id": f"eq.{customer.user_id}", "select": FIELDS,
                "order": "created_at.desc", "limit": "100"},
    )
    if response.status_code != 200:
        raise HTTPException(503, "Could not load support cases")
    return {"cases": response.json()}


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
              "order_id": str(body.order_id) if body.order_id else None,
              "category": body.category, "message": body.message},
    )
    if response.status_code not in (200, 201) or not response.json():
        raise HTTPException(503, "Could not save the support case")
    return response.json()[0]

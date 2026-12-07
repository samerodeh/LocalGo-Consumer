"""Admin-only draft rewards and Plus values; no customer benefit is active."""

from typing import Annotated
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .. import config
from ..auth import CustomerSession, require_customer
from ..postgrest import REST_URL, client, headers

router = APIRouter(prefix="/v1/admin/commercial", tags=["commercial"])
Customer = Annotated[CustomerSession, Depends(require_customer)]
FIELDS = ("points_per_cad,point_value_cents,referral_inviter_points,"
          "referral_invitee_points,plus_monthly_cents,plus_delivery_discount_cents,"
          "publication_status,updated_at")


def require_admin(customer: Customer) -> CustomerSession:
    if customer.app_metadata.get("localgo_role") != "admin":
        raise HTTPException(403, "LocalGO admin access required")
    return customer


Admin = Annotated[CustomerSession, Depends(require_admin)]


def _ready() -> None:
    if not config.SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(503, "Commercial settings are not configured")


class DraftSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    points_per_cad: float = Field(ge=0, le=100)
    point_value_cents: int = Field(ge=0, le=100, strict=True)
    referral_inviter_points: int = Field(ge=0, le=100000, strict=True)
    referral_invitee_points: int = Field(ge=0, le=100000, strict=True)
    plus_monthly_cents: int = Field(ge=0, le=100000, strict=True)
    plus_delivery_discount_cents: int = Field(ge=0, le=10000, strict=True)


@router.get("/settings")
async def get_settings(_admin: Admin):
    _ready()
    response = await client.get(f"{REST_URL}/localgo_commercial_settings",
                                headers=headers(service=True),
                                params={"id": "eq.1", "select": FIELDS, "limit": "1"})
    if response.status_code != 200 or not response.json():
        raise HTTPException(503, "Could not load draft settings")
    return response.json()[0]


@router.put("/settings")
async def put_settings(body: DraftSettings, admin: Admin):
    _ready()
    response = await client.patch(
        f"{REST_URL}/localgo_commercial_settings",
        headers=headers(service=True, prefer="return=representation"),
        params={"id": "eq.1", "select": FIELDS},
        json={**body.model_dump(), "updated_by": str(admin.user_id),
              "updated_at": datetime.now(timezone.utc).isoformat()},
    )
    if response.status_code != 200 or not response.json():
        raise HTTPException(503, "Could not save draft settings")
    return response.json()[0]

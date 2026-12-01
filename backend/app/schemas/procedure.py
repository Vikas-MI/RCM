from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel


class ProcedureIn(BaseModel):
    cpt_code: str = Field(min_length=3, max_length=16)
    description: str | None = Field(default=None, max_length=255)
    icd10_codes: list[str] = Field(default_factory=list)
    units: int = Field(default=1, ge=1, le=99)
    charge: Decimal = Field(gt=0)
    service_date: date | None = None


class ProcedureOut(ORMModel):
    id: UUID
    encounter_id: UUID
    patient_id: UUID
    cpt_code: str
    description: str | None = None
    icd10_codes: list | None = None
    units: int
    charge: Decimal
    service_date: date | None = None
    created_at: datetime | None = None


class ProcedureListOut(BaseModel):
    items: list[ProcedureOut]
    total: int

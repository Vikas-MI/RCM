from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel


class DenialOut(ORMModel):
    id: UUID
    claim_id: UUID
    denial_code: str
    denial_reason: str
    category: str
    denied_amount: Decimal | None = None
    denial_date: date | None = None
    is_appealable: bool
    created_at: datetime | None = None


class AppealOut(ORMModel):
    id: UUID
    claim_id: UUID
    denial_id: UUID
    appeal_status: str
    appeal_letter: str | None = None
    policy_citations: list | None = None
    ai_generated: bool
    submitted_at: datetime | None = None
    outcome_at: datetime | None = None
    created_at: datetime | None = None


class ClaimStatusEventOut(ORMModel):
    id: UUID
    previous_status: str | None = None
    new_status: str
    source: str
    message: str | None = None
    created_at: datetime | None = None


class ClaimOut(ORMModel):
    id: UUID
    patient_id: UUID
    encounter_id: UUID | None = None
    payer_id: UUID | None = None
    eligibility_request_id: UUID | None = None
    claim_number: str
    claim_status: str
    service_date: date | None = None
    cpt_codes: list | None = None
    diagnosis_codes: list | None = None
    billed_amount: Decimal | None = None
    paid_amount: Decimal | None = None
    notes: str | None = None
    source: str
    denials: list[DenialOut] = []
    appeals: list[AppealOut] = []
    status_events: list[ClaimStatusEventOut] = []
    created_at: datetime | None = None


class ClaimListOut(BaseModel):
    items: list[ClaimOut]
    total: int


class ClaimSubmitIn(BaseModel):
    patient_id: UUID
    encounter_id: UUID | None = None
    payer_id: UUID | None = None
    # Required for the normal workflow: the ACTIVE eligibility check to rely on.
    # If omitted, the latest eligibility check for the patient is used.
    eligibility_request_id: UUID | None = None
    # Preferred: claim lines come from saved procedures on the encounter.
    procedure_ids: list[UUID] = Field(default_factory=list)
    # Legacy free-text fallback (used only when procedure_ids is empty).
    service_date: date
    cpt_codes: list[str] = Field(default_factory=list)
    diagnosis_codes: list[str] = Field(default_factory=list)
    billed_amount: Decimal | None = None
    notes: str | None = None


class ClaimStatus276Out(BaseModel):
    claim_id: UUID
    claim_number: str
    transaction: str
    previous_status: str
    current_status: str
    stc_code: str
    stc_description: str
    paid_amount: Decimal | None = None
    checked_at: datetime
    claim: ClaimOut


class AppealOutcomeIn(BaseModel):
    outcome: Literal["won", "lost"]
    # Amount the payer pays after a successful appeal. Defaults to 80% of billed.
    paid_amount: Decimal | None = None


class AssistantAskIn(BaseModel):
    question: str
    patient_id: UUID | None = None


class AssistantAskOut(BaseModel):
    answer: str
    modules_used: list[str]
    citations: list
    patient_id: str | None = None
    disclaimer: str

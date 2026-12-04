from datetime import datetime, timezone
from decimal import Decimal
import uuid

from sqlalchemy import DateTime, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


class DenialAutomationCase(Base):
    """Comprehensive mock case for AI Claim Denial & Appeal Automation."""

    __tablename__ = "denial_automation_cases"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    claim_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    patient_name: Mapped[str] = mapped_column(String(120), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    payer_name: Mapped[str] = mapped_column(String(120), nullable=False)
    provider_name: Mapped[str] = mapped_column(String(120), nullable=False)
    service_date: Mapped[str] = mapped_column(String(20), nullable=False)
    icd10_codes: Mapped[list] = mapped_column(JSONB, default=list)
    cpt_codes: Mapped[list] = mapped_column(JSONB, default=list)

    billed_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    allowed_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    paid_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    patient_responsibility: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    denied_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    recovered_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))

    status: Mapped[str] = mapped_column(String(48), default="Denied", nullable=False)
    denial_category: Mapped[str | None] = mapped_column(String(64), nullable=True)
    carc_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    rarc_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    denial_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Rich structured payloads for documents, AI analysis, decision, letter, review, submission, retry, audit
    documents: Mapped[list] = mapped_column(JSONB, default=list)
    ai_analysis: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    decision: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    appeal_letter: Mapped[str | None] = mapped_column(Text, nullable=True)
    human_review: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    submission: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    payer_response: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, default=0)
    max_retries: Mapped[int] = mapped_column(Integer, default=3)
    retry_history: Mapped[list] = mapped_column(JSONB, default=list)
    ai_logs: Mapped[list] = mapped_column(JSONB, default=list)
    audit_logs: Mapped[list] = mapped_column(JSONB, default=list)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)

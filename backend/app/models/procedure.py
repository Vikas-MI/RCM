from datetime import date
from decimal import Decimal
from typing import Optional
from uuid import UUID

from sqlalchemy import Date, ForeignKey, Index, Integer, Numeric, String
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.base import TimestampMixin, UUIDPrimaryKeyMixin


class Procedure(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """A billable service (CPT) performed during an encounter."""

    __tablename__ = "procedures"
    __table_args__ = (Index("ix_procedures_encounter_id", "encounter_id"),)

    encounter_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("encounters.id"), nullable=False
    )
    patient_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("patients.id"), nullable=False
    )
    cpt_code: Mapped[str] = mapped_column(String(16), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    icd10_codes: Mapped[Optional[list]] = mapped_column(JSONB, nullable=True)
    units: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    charge: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    service_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)

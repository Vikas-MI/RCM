"""Procedures, claim status timeline, eligibility link on claims, appeal outcome date.

Revision ID: 20261201_0003
Revises: 20261112_0002
Create Date: 2026-12-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20261201_0003"
down_revision: Union[str, None] = "20261112_0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _columns(inspector, table: str) -> set[str]:
    return {c["name"] for c in inspector.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "procedures" not in tables:
        op.create_table(
            "procedures",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("encounter_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("encounters.id"), nullable=False),
            sa.Column("patient_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("patients.id"), nullable=False),
            sa.Column("cpt_code", sa.String(16), nullable=False),
            sa.Column("description", sa.String(255), nullable=True),
            sa.Column("icd10_codes", postgresql.JSONB(), nullable=True),
            sa.Column("units", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("charge", sa.Numeric(12, 2), nullable=False),
            sa.Column("service_date", sa.Date(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_procedures_encounter_id", "procedures", ["encounter_id"])

    if "claim_status_events" not in tables:
        op.create_table(
            "claim_status_events",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("claim_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("claims.id"), nullable=False),
            sa.Column("previous_status", sa.String(32), nullable=True),
            sa.Column("new_status", sa.String(32), nullable=False),
            sa.Column("source", sa.String(32), nullable=False),
            sa.Column("message", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_claim_status_events_claim_id", "claim_status_events", ["claim_id"])

    if "claims" in tables and "eligibility_request_id" not in _columns(insp, "claims"):
        op.add_column(
            "claims",
            sa.Column(
                "eligibility_request_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("eligibility_requests.id"),
                nullable=True,
            ),
        )

    if "appeals" in tables and "outcome_at" not in _columns(insp, "appeals"):
        op.add_column("appeals", sa.Column("outcome_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "outcome_at" in _columns(insp, "appeals"):
        op.drop_column("appeals", "outcome_at")
    if "eligibility_request_id" in _columns(insp, "claims"):
        op.drop_column("claims", "eligibility_request_id")
    op.drop_index("ix_claim_status_events_claim_id", table_name="claim_status_events")
    op.drop_table("claim_status_events")
    op.drop_index("ix_procedures_encounter_id", table_name="procedures")
    op.drop_table("procedures")

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.encounter import Encounter
from app.models.procedure import Procedure
from app.schemas.procedure import ProcedureIn


def list_procedures(db: Session, encounter_id: UUID) -> list[Procedure]:
    return list(
        db.scalars(
            select(Procedure)
            .where(Procedure.encounter_id == encounter_id)
            .order_by(Procedure.created_at)
        ).all()
    )


def create_procedure(db: Session, encounter_id: UUID, body: ProcedureIn) -> Procedure:
    encounter = db.get(Encounter, encounter_id)
    if not encounter:
        raise HTTPException(404, "Encounter not found")

    proc = Procedure(
        encounter_id=encounter.id,
        patient_id=encounter.patient_id,
        cpt_code=body.cpt_code.strip().upper(),
        description=(body.description or "").strip() or None,
        icd10_codes=[c.strip().upper() for c in body.icd10_codes if c.strip()],
        units=body.units,
        charge=body.charge,
        service_date=body.service_date or (encounter.start_date.date() if encounter.start_date else None),
    )
    db.add(proc)
    db.commit()
    db.refresh(proc)
    return proc

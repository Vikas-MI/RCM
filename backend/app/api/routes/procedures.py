from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.procedure import ProcedureIn, ProcedureListOut, ProcedureOut
from app.services import procedure_service

router = APIRouter(tags=["procedures"])


@router.get("/encounters/{encounter_id}/procedures", response_model=ProcedureListOut)
def list_procedures(encounter_id: UUID, db: Session = Depends(get_db)):
    items = procedure_service.list_procedures(db, encounter_id)
    return {"items": items, "total": len(items)}


@router.post(
    "/encounters/{encounter_id}/procedures",
    response_model=ProcedureOut,
    status_code=status.HTTP_201_CREATED,
)
def create_procedure(encounter_id: UUID, body: ProcedureIn, db: Session = Depends(get_db)):
    """Record a billable procedure (CPT) performed during an encounter."""
    return procedure_service.create_procedure(db, encounter_id, body)

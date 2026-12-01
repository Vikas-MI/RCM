from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.claim import (
    AppealOut,
    AppealOutcomeIn,
    ClaimListOut,
    ClaimOut,
    ClaimStatus276Out,
    ClaimSubmitIn,
    DenialOut,
)
from app.services import claims_service

router = APIRouter(tags=["claims"])


@router.get("/claims", response_model=ClaimListOut)
def list_claims(db: Session = Depends(get_db)):
    items = claims_service.list_claims(db)
    return {"items": items, "total": len(items)}


@router.post("/claims/submit", response_model=ClaimOut, status_code=201)
def submit_claim(body: ClaimSubmitIn, db: Session = Depends(get_db)):
    """Build an 837P-shaped claim from saved procedures and submit it (simulated).

    Requires an ACTIVE eligibility check for the patient (409 otherwise).
    """
    return claims_service.submit_claim(
        db,
        patient_id=body.patient_id,
        encounter_id=body.encounter_id,
        payer_id=body.payer_id,
        eligibility_request_id=body.eligibility_request_id,
        procedure_ids=body.procedure_ids,
        service_date=body.service_date,
        cpt_codes=body.cpt_codes,
        diagnosis_codes=body.diagnosis_codes,
        billed_amount=body.billed_amount,
        notes=body.notes,
    )


@router.post("/claims/{claim_id}/track-status", response_model=ClaimStatus276Out)
def track_claim_status(claim_id: UUID, db: Session = Depends(get_db)):
    """Run X12 276/277 Claim Status Inquiry against the clearinghouse."""
    return claims_service.track_claim_status_276(db, claim_id)


@router.get("/denials", response_model=list[DenialOut])
def list_denials(db: Session = Depends(get_db)):
    return claims_service.list_denials(db)


@router.post("/denials/{denial_id}/appeal", response_model=AppealOut, status_code=201)
def draft_appeal(denial_id: UUID, db: Session = Depends(get_db)):
    """ELI5: AI drafts a polite letter saying why the denial was wrong, citing policies."""
    return claims_service.create_appeal_from_denial(db, denial_id)


@router.post("/appeals/{appeal_id}/submit", response_model=AppealOut)
def submit_appeal(appeal_id: UUID, db: Session = Depends(get_db)):
    """Submit a drafted clinical appeal letter."""
    return claims_service.submit_appeal(db, appeal_id)


@router.post("/appeals/{appeal_id}/outcome", response_model=AppealOut)
def appeal_outcome(appeal_id: UUID, body: AppealOutcomeIn, db: Session = Depends(get_db)):
    """Record the payer's decision on a submitted appeal (simulated)."""
    return claims_service.record_appeal_outcome(
        db, appeal_id, body.outcome, body.paid_amount
    )

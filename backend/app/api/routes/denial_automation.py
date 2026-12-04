from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.denial_automation import DenialAutomationCase
from app.services import denial_automation_service as svc

router = APIRouter(prefix="/denial-automation", tags=["denial-automation"])


class DocUploadIn(BaseModel):
    doc_type: str
    filename: str
    notes: str | None = None


class AppealDraftIn(BaseModel):
    custom_letter: str | None = None


class HumanReviewIn(BaseModel):
    reviewer_id: str = "REV-ADMIN-01"
    decision: str  # APPROVE | EDIT_AND_APPROVE | REJECT | REQUEST_DOCS | SEND_BACK_TO_AI
    comments: str = ""
    edited_letter: str | None = None


class SubmitPayerIn(BaseModel):
    channel: str = "Electronic"
    simulate_outcome: str = "Appeal Approved"


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    svc.seed_30_synthetic_claims(db)
    return svc.compute_dashboard(db)


@router.get("/cases")
def list_cases(
    status: str | None = None,
    q: str | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
):
    svc.seed_30_synthetic_claims(db)
    stmt = select(DenialAutomationCase)
    if status:
        stmt = stmt.where(DenialAutomationCase.status == status)
    items = list(db.scalars(stmt.order_by(DenialAutomationCase.claim_number.asc())).all())
    if q:
        ql = q.lower()
        items = [
            c
            for c in items
            if ql in c.claim_number.lower()
            or ql in c.patient_name.lower()
            or ql in c.payer_name.lower()
            or ql in (c.carc_code or "").lower()
        ]
    return {"items": items[skip : skip + limit], "total": len(items)}


@router.post("/cases/{case_id}/documents")
def upload_doc(case_id: str, body: DocUploadIn, db: Session = Depends(get_db)):
    return svc.upload_document(db, case_id, doc_type=body.doc_type, filename=body.filename, notes=body.notes)


@router.post("/cases/{case_id}/analyze")
def analyze(case_id: str, db: Session = Depends(get_db)):
    return svc.run_ai_analysis(db, case_id)


@router.post("/cases/{case_id}/draft-appeal")
def draft_appeal(case_id: str, body: AppealDraftIn, db: Session = Depends(get_db)):
    return svc.draft_ai_appeal(db, case_id, custom_letter=body.custom_letter)


@router.post("/cases/{case_id}/human-review")
def human_review(case_id: str, body: HumanReviewIn, db: Session = Depends(get_db)):
    return svc.human_review(
        db,
        case_id,
        reviewer_id=body.reviewer_id,
        decision=body.decision,
        comments=body.comments,
        edited_letter=body.edited_letter,
    )


@router.post("/cases/{case_id}/submit")
def submit_payer(case_id: str, body: SubmitPayerIn, db: Session = Depends(get_db)):
    return svc.submit_to_mock_payer(
        db, case_id, channel=body.channel, simulate_outcome=body.simulate_outcome
    )


@router.post("/cases/{case_id}/retry")
def retry(case_id: str, db: Session = Depends(get_db)):
    return svc.retry_technical_failure(db, case_id)


class CreateClaimIn(BaseModel):
    patient_name: str
    patient_id: str
    payer_name: str
    provider_name: str
    service_date: str
    icd10_codes: list[str]
    cpt_codes: list[str]
    billed_amount: float


class AdjudicateIn(BaseModel):
    outcome: str = "Denied"
    carc: str = "CO-50"


class CorrectedClaimIn(BaseModel):
    corrected_cpt: str
    reason: str = "Updated CPT/modifier per payer rule"


@router.get("/scenarios")
def list_scenarios():
    return {"items": svc.DEMO_SCENARIOS}


@router.post("/scenarios/{scenario_id}/run")
def run_scenario(scenario_id: int, db: Session = Depends(get_db)):
    return svc.run_demo_scenario(db, scenario_id)


@router.post("/claims/create", status_code=201)
def create_claim(body: CreateClaimIn, db: Session = Depends(get_db)):
    from decimal import Decimal
    return svc.create_new_claim(
        db,
        patient_name=body.patient_name,
        patient_id=body.patient_id,
        payer_name=body.payer_name,
        provider_name=body.provider_name,
        service_date=body.service_date,
        icd10_codes=body.icd10_codes,
        cpt_codes=body.cpt_codes,
        billed_amount=Decimal(str(body.billed_amount)),
    )


@router.post("/cases/{case_id}/scrub")
def scrub(case_id: str, db: Session = Depends(get_db)):
    return svc.scrub_claim(db, case_id)


@router.post("/cases/{case_id}/submit-claim")
def submit_initial(case_id: str, db: Session = Depends(get_db)):
    return svc.submit_initial_claim(db, case_id)


@router.post("/cases/{case_id}/adjudicate")
def adjudicate(case_id: str, body: AdjudicateIn, db: Session = Depends(get_db)):
    return svc.adjudicate_claim(db, case_id, outcome=body.outcome, carc=body.carc)


@router.post("/cases/{case_id}/corrected-claim")
def corrected_claim(case_id: str, body: CorrectedClaimIn, db: Session = Depends(get_db)):
    return svc.create_corrected_claim(db, case_id, corrected_cpt=body.corrected_cpt, reason=body.reason)


@router.post("/cases/{case_id}/post-payment")
def post_payment(case_id: str, db: Session = Depends(get_db)):
    return svc.post_payment_and_close(db, case_id)

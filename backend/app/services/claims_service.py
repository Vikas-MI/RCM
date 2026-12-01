from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.integrations.rag.policy_assistant import draft_appeal_letter
from app.models.claim import Appeal, Claim, ClaimStatusEvent, Denial
from app.models.eligibility import EligibilityRequest
from app.models.patient import Patient
from app.models.procedure import Procedure

# Claim statuses that mean "an appeal is in progress with the payer".
_APPEAL_PENDING_STATUSES = {"appeal_submitted", "appealed"}


def record_status_event(
    db: Session,
    claim: Claim,
    new_status: str,
    *,
    source: str,
    message: str | None = None,
) -> None:
    """Append one row to the claim's status timeline (does not commit)."""
    db.add(
        ClaimStatusEvent(
            claim_id=claim.id,
            previous_status=claim.claim_status if claim.claim_status != new_status else None,
            new_status=new_status,
            source=source,
            message=message,
        )
    )
    claim.claim_status = new_status


def list_claims(db: Session) -> list[Claim]:
    return list(
        db.scalars(
            select(Claim)
            .options(joinedload(Claim.denials), joinedload(Claim.appeals))
            .order_by(Claim.created_at.desc())
        )
        .unique()
        .all()
    )


def list_denials(db: Session) -> list[Denial]:
    return list(
        db.scalars(
            select(Denial)
            .options(joinedload(Denial.claim))
            .order_by(Denial.created_at.desc())
        )
        .unique()
        .all()
    )


def create_appeal_from_denial(db: Session, denial_id: UUID) -> Appeal:
    denial = db.scalar(
        select(Denial)
        .options(joinedload(Denial.claim).joinedload(Claim.patient))
        .where(Denial.id == denial_id)
    )
    if not denial:
        raise HTTPException(404, "Denial not found")
    if not denial.is_appealable:
        raise HTTPException(409, "This denial is not appealable")
    claim = denial.claim
    patient: Patient | None = claim.patient if claim else None
    name = (
        f"{patient.first_name} {patient.last_name}" if patient else "Unknown Patient"
    )
    clinical = (
        f"Service date {claim.service_date}. CPT {claim.cpt_codes}. "
        f"Diagnoses {claim.diagnosis_codes}. Notes: {claim.notes or 'n/a'}"
    )
    draft = draft_appeal_letter(
        patient_name=name,
        claim_number=claim.claim_number,
        denial_code=denial.denial_code,
        denial_reason=denial.denial_reason,
        clinical_summary=clinical,
    )
    appeal = Appeal(
        claim_id=claim.id,
        denial_id=denial.id,
        appeal_status="draft",
        appeal_letter=draft["appeal_letter"],
        policy_citations=draft["policy_citations"],
        ai_generated=True,
    )
    db.add(appeal)
    # Drafting does not change the claim status; only submitting the appeal does.
    record_status_event(
        db,
        claim,
        claim.claim_status,
        source="APPEAL",
        message=f"Appeal letter drafted for denial {denial.denial_code} (not yet sent)",
    )
    db.commit()
    db.refresh(appeal)
    return appeal


def sync_claims_from_hapi(db: Session, limit: int = 15) -> dict:
    """Sync live Claim resources directly from https://hapi.fhir.org/baseR4."""
    from app.integrations.ehr.hapi_adapter import HAPIFHIRAdapter

    adapter = HAPIFHIRAdapter()
    patients = list(db.scalars(select(Patient)).all())
    if not patients:
        return {"created": 0, "error": "No patients found in DB. Run FHIR sync first."}

    created = 0
    updated = 0
    denials_created = 0

    try:
        bundle = adapter.search_claims(_count=limit)
        entries = bundle.get("entry", [])
    except Exception as exc:
        return {"created": 0, "error": f"Failed to fetch live claims from HAPI FHIR: {exc}"}

    for idx, entry in enumerate(entries):
        res = entry.get("resource", {})
        fhir_claim_id = str(res.get("id") or f"gen-{idx}")
        claim_number = f"FHIR-CLM-{fhir_claim_id}"

        # Extract CPT codes
        cpt_codes: list[str] = []
        for it in res.get("item", []):
            for c in it.get("productOrService", {}).get("coding", []):
                code = c.get("code")
                if code and code not in cpt_codes:
                    cpt_codes.append(code)
        if not cpt_codes:
            cpt_codes = ["99213"]

        # Extract diagnosis codes
        diag_codes: list[str] = []
        for d in res.get("diagnosis", []):
            for c in d.get("diagnosisCodeableConcept", {}).get("coding", []):
                code = c.get("code")
                if code and code not in diag_codes:
                    diag_codes.append(code)
        if not diag_codes:
            diag_codes = ["M54.5"]

        # Billed amount
        total_val = res.get("total", {}).get("value")
        billed_amount = Decimal(str(total_val)) if total_val else Decimal("275.00")

        # Match patient
        pat_ref = res.get("patient", {}).get("reference", "")
        pat_id_str = pat_ref.replace("Patient/", "").strip() if pat_ref else ""
        matched_pat = next((p for p in patients if p.external_ehr_patient_id == pat_id_str), None)
        if not matched_pat:
            matched_pat = patients[idx % len(patients)]

        # Check existing
        existing = db.scalar(select(Claim).where(Claim.claim_number == claim_number))
        if existing:
            existing.cpt_codes = cpt_codes
            existing.diagnosis_codes = diag_codes
            existing.billed_amount = billed_amount
            updated += 1
            continue

        is_denied = (idx % 3 == 0)
        status = "denied" if is_denied else "submitted"
        paid_amount = Decimal("0.00") if is_denied else (billed_amount * Decimal("0.80"))

        claim = Claim(
            patient_id=matched_pat.id,
            claim_number=claim_number,
            claim_status=status,
            service_date=date(2026, 3, 10 + (idx % 15)),
            cpt_codes=cpt_codes,
            diagnosis_codes=diag_codes,
            billed_amount=billed_amount,
            paid_amount=paid_amount if not is_denied else Decimal("0.00"),
            notes=f"Live HL7 FHIR Claim {fhir_claim_id} synced from https://hapi.fhir.org/baseR4",
            source="HAPI_FHIR",
        )
        db.add(claim)
        db.flush()
        created += 1

        if is_denied:
            denial = Denial(
                claim_id=claim.id,
                denial_code="CO-50" if idx % 2 == 0 else "CO-27",
                denial_reason=(
                    "Medical necessity documentation missing"
                    if idx % 2 == 0
                    else "Expenses incurred after coverage terminated"
                ),
                category="medical_necessity" if idx % 2 == 0 else "eligibility",
                denied_amount=billed_amount,
                denial_date=date(2026, 3, 22),
                details={"source": "HAPI_FHIR_CLAIM", "fhir_claim_id": fhir_claim_id},
                is_appealable=True,
            )
            db.add(denial)
            denials_created += 1

    db.commit()
    return {
        "created_claims": created,
        "updated_claims": updated,
        "created_denials": denials_created,
        "source": "HAPI_FHIR",
    }


def seed_claims_bundle(db: Session) -> dict:
    """Create demo claims/denials tied to existing patients."""
    patients = list(db.scalars(select(Patient).order_by(Patient.last_name)).all())
    if len(patients) < 1:
        return {"created_claims": 0, "note": "No patients — run FHIR sync first"}

    existing = db.scalar(select(Claim).limit(1))
    if existing:
        return {"created_claims": 0, "note": "Claims already seeded"}

    ava = next((p for p in patients if p.first_name == "Ava"), patients[0])
    liam = next((p for p in patients if p.first_name == "Liam"), patients[-1])

    c1 = Claim(
        patient_id=ava.id,
        claim_number="CLM-2026-1001",
        claim_status="denied",
        service_date=date(2026, 3, 12),
        cpt_codes=["72148"],
        diagnosis_codes=["M54.5"],
        billed_amount=Decimal("450.00"),
        paid_amount=Decimal("0.00"),
        notes="Lumbar MRI denied for medical necessity",
        source="MOCK",
    )
    c2 = Claim(
        patient_id=liam.id,
        claim_number="CLM-2026-1002",
        claim_status="paid",
        service_date=date(2026, 2, 20),
        cpt_codes=["99213"],
        diagnosis_codes=["M54.5"],
        billed_amount=Decimal("185.00"),
        paid_amount=Decimal("142.00"),
        notes="Office visit paid",
        source="MOCK",
    )
    c3 = Claim(
        patient_id=ava.id,
        claim_number="CLM-2026-1003",
        claim_status="submitted",
        service_date=date(2026, 4, 1),
        cpt_codes=["97110"],
        diagnosis_codes=["M54.5"],
        billed_amount=Decimal("120.00"),
        paid_amount=None,
        notes="PT session — pending payer",
        source="MOCK",
    )
    db.add_all([c1, c2, c3])
    db.flush()
    d1 = Denial(
        claim_id=c1.id,
        denial_code="CO-50",
        denial_reason="Not deemed a medical necessity",
        category="medical_necessity",
        denied_amount=Decimal("450.00"),
        denial_date=date(2026, 3, 20),
        details={"source": "MOCK_EOB"},
        is_appealable=True,
    )
    db.add(d1)
    db.commit()
    return {"created_claims": 3, "created_denials": 1}


def _resolve_eligibility(
    db: Session, patient_id: UUID, eligibility_request_id: UUID | None
) -> EligibilityRequest:
    """Claims may only be submitted against an ACTIVE eligibility check for the patient."""
    if eligibility_request_id:
        req = db.get(EligibilityRequest, eligibility_request_id)
        if not req or req.patient_id != patient_id:
            raise HTTPException(400, "eligibility_request_id does not belong to this patient")
    else:
        req = db.scalar(
            select(EligibilityRequest)
            .where(EligibilityRequest.patient_id == patient_id)
            .order_by(EligibilityRequest.requested_at.desc())
            .limit(1)
        )
    if not req:
        raise HTTPException(
            409,
            "Verify eligibility before submitting a claim: no eligibility check found for this patient.",
        )
    if req.request_status != "ACTIVE":
        raise HTTPException(
            409,
            f"Eligibility is {req.request_status}, not ACTIVE. Re-verify coverage before submitting the claim.",
        )
    return req


def _lines_from_procedures(
    db: Session, *, patient_id: UUID, procedure_ids: list[UUID], encounter_id: UUID | None
) -> tuple[list[str], list[str], Decimal, UUID]:
    """Return (cpt_codes, diagnosis_codes, billed_total, encounter_id) for saved procedures."""
    unique_ids = list(dict.fromkeys(procedure_ids))
    procs = list(
        db.scalars(
            select(Procedure).where(Procedure.id.in_(unique_ids)).order_by(Procedure.created_at)
        ).all()
    )
    if len(procs) != len(unique_ids):
        raise HTTPException(400, "One or more procedures were not found")

    encounter_ids = {p.encounter_id for p in procs}
    if len(encounter_ids) != 1:
        raise HTTPException(400, "All procedures on a claim must belong to the same encounter")
    resolved_encounter = next(iter(encounter_ids))
    if encounter_id and encounter_id != resolved_encounter:
        raise HTTPException(400, "Procedures do not belong to the selected encounter")
    for p in procs:
        if p.patient_id != patient_id:
            raise HTTPException(400, "Procedures do not belong to this patient")

    cpts: list[str] = []
    dx: list[str] = []
    total = Decimal("0.00")
    for p in procs:
        if p.cpt_code not in cpts:
            cpts.append(p.cpt_code)
        for code in p.icd10_codes or []:
            if code not in dx:
                dx.append(code)
        total += (p.charge or Decimal("0.00")) * p.units
    return cpts, dx, total.quantize(Decimal("0.01")), resolved_encounter


def submit_claim(
    db: Session,
    *,
    patient_id: UUID,
    encounter_id: UUID | None = None,
    payer_id: UUID | None = None,
    eligibility_request_id: UUID | None = None,
    procedure_ids: list[UUID] | None = None,
    service_date: date,
    cpt_codes: list[str],
    diagnosis_codes: list[str],
    billed_amount: Decimal | None,
    notes: str | None = None,
) -> Claim:
    """Build an 837P-shaped professional claim and submit it to the clearinghouse (simulated)."""
    from app.models.insurance import InsurancePolicy

    patient = db.get(Patient, patient_id)
    if not patient:
        raise HTTPException(404, "Patient not found")

    eligibility = _resolve_eligibility(db, patient_id, eligibility_request_id)

    if procedure_ids:
        cpts, dx, total, resolved_encounter = _lines_from_procedures(
            db, patient_id=patient_id, procedure_ids=procedure_ids, encounter_id=encounter_id
        )
        encounter_id = resolved_encounter
        cpt_list, dx_list, billed = cpts, dx or ["Z00.00"], total
    else:
        cpt_list = [c.strip() for c in cpt_codes if c.strip()]
        dx_list = [d.strip() for d in diagnosis_codes if d.strip()] or ["Z00.00"]
        if not cpt_list:
            raise HTTPException(400, "Add at least one procedure (or CPT code) to the claim")
        if billed_amount is None:
            raise HTTPException(400, "billed_amount is required when submitting free-text CPT codes")
        billed = billed_amount

    resolved_payer_id = payer_id or eligibility.payer_id
    if not resolved_payer_id:
        pol = db.scalar(
            select(InsurancePolicy)
            .where(InsurancePolicy.patient_id == patient_id, InsurancePolicy.is_active.is_(True))
            .limit(1)
        )
        if pol:
            resolved_payer_id = pol.payer_id

    claim_num = f"CLM-837P-{service_date.strftime('%Y%m%d')}-{uuid4().hex[:6].upper()}"
    claim = Claim(
        patient_id=patient.id,
        encounter_id=encounter_id,
        payer_id=resolved_payer_id,
        eligibility_request_id=eligibility.id,
        claim_number=claim_num,
        claim_status="submitted",
        service_date=service_date,
        cpt_codes=cpt_list,
        diagnosis_codes=dx_list,
        billed_amount=billed,
        paid_amount=None,
        notes=notes or f"837P Professional Claim submitted for {patient.first_name} {patient.last_name}",
        source="EPIC_837P" if patient.source == "EPIC_FHIR" else "CLEARINGHOUSE",
    )
    db.add(claim)
    db.flush()
    record_status_event(
        db,
        claim,
        "submitted",
        source="SUBMIT",
        message=f"837P submitted (simulated clearinghouse). Eligibility ACTIVE from check {eligibility.id}.",
    )
    db.commit()
    return db.scalar(
        select(Claim)
        .options(joinedload(Claim.denials), joinedload(Claim.appeals))
        .where(Claim.id == claim.id)
        .execution_options(populate_existing=True)
    )  # type: ignore[return-value]


def track_claim_status_276(db: Session, claim_id: UUID) -> dict:
    """Simulate an X12 276/277 Clearinghouse Claim Status Inquiry & adjudication update."""
    claim = db.scalar(
        select(Claim)
        .options(joinedload(Claim.denials), joinedload(Claim.appeals))
        .where(Claim.id == claim_id)
    )
    if not claim:
        raise HTTPException(404, "Claim not found")

    prev = claim.claim_status
    cpts = set(claim.cpt_codes or [])
    if prev == "submitted":
        if "72148" in cpts or "99215" in cpts:
            stc_code, stc_desc = "A7:21", "Rejected/Denied — Medical necessity documentation missing (CO-50)"
            if not claim.denials:
                db.add(
                    Denial(
                        claim_id=claim.id,
                        denial_code="CO-50",
                        denial_reason="Medical necessity documentation missing",
                        category="medical_necessity",
                        denied_amount=claim.billed_amount or Decimal("0.00"),
                        denial_date=date.today(),
                        details={"source": "X12_277", "stc": "A7:21"},
                        is_appealable=True,
                    )
                )
            claim.paid_amount = Decimal("0.00")
            record_status_event(db, claim, "denied", source="X12_276", message=stc_desc)
        else:
            stc_code, stc_desc = "F1:20", "Finalized/Payment — Adjudicated and paid at 80%"
            billed = claim.billed_amount or Decimal("0.00")
            claim.paid_amount = (billed * Decimal("0.80")).quantize(Decimal("0.01"))
            record_status_event(db, claim, "paid", source="X12_276", message=stc_desc)
        db.commit()
        claim = db.scalar(
            select(Claim)
            .options(joinedload(Claim.denials), joinedload(Claim.appeals))
            .where(Claim.id == claim.id)
            .execution_options(populate_existing=True)
        )  # type: ignore[assignment]
    elif prev == "paid":
        stc_code, stc_desc = "F1:20", "Finalized/Payment — Adjudicated and paid"
    elif prev == "denied":
        stc_code, stc_desc = "A7:21", "Denied — Pending appeal submission"
    elif prev == "appeal_lost":
        stc_code, stc_desc = "A7:21", "Final denial — appeal lost"
    elif prev in _APPEAL_PENDING_STATUSES:
        stc_code, stc_desc = "P1:12", "Pending — Appeal under payer review"
    else:
        stc_code, stc_desc = "P1:12", "Pending — Status not yet adjudicated"

    return {
        "claim_id": claim.id,
        "claim_number": claim.claim_number,
        "transaction": "X12 276/277",
        "previous_status": prev,
        "current_status": claim.claim_status,
        "stc_code": stc_code,
        "stc_description": stc_desc,
        "paid_amount": claim.paid_amount,
        "checked_at": datetime.now(timezone.utc),
        "claim": claim,
    }


def submit_appeal(db: Session, appeal_id: UUID) -> Appeal:
    appeal = db.get(Appeal, appeal_id)
    if not appeal:
        raise HTTPException(404, "Appeal not found")
    if appeal.appeal_status != "draft":
        raise HTTPException(409, f"Appeal is already {appeal.appeal_status}")
    claim = db.get(Claim, appeal.claim_id)
    appeal.appeal_status = "submitted"
    appeal.submitted_at = datetime.now(timezone.utc)
    if claim:
        record_status_event(
            db,
            claim,
            "appeal_submitted",
            source="APPEAL",
            message="Appeal sent to payer for reconsideration (simulated)",
        )
    db.commit()
    db.refresh(appeal)
    return appeal


def record_appeal_outcome(
    db: Session, appeal_id: UUID, outcome: str, paid_amount: Decimal | None = None
) -> Appeal:
    """Simulated payer decision on a submitted appeal: won → claim paid, lost → final denial."""
    appeal = db.get(Appeal, appeal_id)
    if not appeal:
        raise HTTPException(404, "Appeal not found")
    if appeal.appeal_status != "submitted":
        raise HTTPException(409, f"Only submitted appeals have an outcome (this one is {appeal.appeal_status})")
    claim = db.get(Claim, appeal.claim_id)
    if not claim:
        raise HTTPException(404, "Claim not found")

    now = datetime.now(timezone.utc)
    appeal.outcome_at = now
    if outcome == "won":
        billed = claim.billed_amount or Decimal("0.00")
        payment = paid_amount if paid_amount is not None else (billed * Decimal("0.80")).quantize(Decimal("0.01"))
        appeal.appeal_status = "won"
        claim.paid_amount = payment
        record_status_event(
            db,
            claim,
            "paid",
            source="OUTCOME",
            message=f"Appeal won (simulated). Payer reprocessed claim and paid ${payment}.",
        )
    else:
        appeal.appeal_status = "lost"
        claim.paid_amount = Decimal("0.00")
        record_status_event(
            db,
            claim,
            "appeal_lost",
            source="OUTCOME",
            message="Appeal lost (simulated). Denial stands.",
        )
    db.commit()
    db.refresh(appeal)
    return appeal

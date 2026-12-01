"""Prepare the claims demo for Derrick Lin (Epic sandbox patient).

Creates two claims, each on its own encounter (a claim bundles all procedures on its encounter):

1. Denied MRI claim — CPT 72148 is denied (CO-50) by the simulated 276/277 check.
   An AI appeal is drafted and left in `draft` so the presenter can click "Submit Appeal".
2. Paid office-visit claim — CPT 99213 is paid at 80%.

Uses the same service functions as the API, so status history and denials are real rows.
Idempotent per claim: rerunning only creates what is missing.

Run:  python -m app.seed.demo_claims
"""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import select

from app.core.database import SessionLocal
from app.models import Claim, Encounter, InsurancePolicy, Patient, Procedure
from app.services import claims_service
from app.services.eligibility_service import verify_eligibility

DEMO_FIRST = "Derrick"
DEMO_LAST = "Lin"
DENIED_NOTE = "Demo claim: denied MRI (CO-50) — appeal drafted for presenter"
PAID_NOTE = "Demo claim: office visit paid at 80%"


def _find_claim_by_note(db, patient: Patient, note: str) -> Claim | None:
    return db.scalar(select(Claim).where(Claim.patient_id == patient.id, Claim.notes == note))


def _get_or_create_encounter(db, patient: Patient, *, start: datetime, encounter_type: str, reason: str) -> Encounter:
    existing = db.scalar(
        select(Encounter).where(
            Encounter.patient_id == patient.id,
            Encounter.encounter_type == encounter_type,
        )
    )
    if existing:
        return existing
    enc = Encounter(
        patient_id=patient.id,
        external_ehr_encounter_id=f"demo-{patient.last_name.lower()}-{start.date().isoformat()}",
        encounter_type=encounter_type,
        encounter_status="finished",
        encounter_class="AMB",
        start_date=start,
        end_date=start,
        reason=reason,
    )
    db.add(enc)
    db.flush()
    return enc


def _get_or_create_procedure(
    db,
    *,
    encounter: Encounter,
    cpt: str,
    description: str,
    charge: Decimal,
    service_date: date,
) -> Procedure:
    existing = db.scalar(
        select(Procedure).where(Procedure.encounter_id == encounter.id, Procedure.cpt_code == cpt)
    )
    if existing:
        return existing
    proc = Procedure(
        encounter_id=encounter.id,
        patient_id=encounter.patient_id,
        cpt_code=cpt,
        description=description,
        icd10_codes=["M54.5"],
        units=1,
        charge=charge,
        service_date=service_date,
    )
    db.add(proc)
    db.flush()
    return proc


def seed_demo_claims(db) -> dict:
    patient = db.scalar(
        select(Patient).where(Patient.first_name == DEMO_FIRST, Patient.last_name == DEMO_LAST)
    )
    if not patient:
        return {"status": "skipped", "reason": f"Patient {DEMO_FIRST} {DEMO_LAST} not found. Sync Epic first."}

    policy = db.scalar(
        select(InsurancePolicy)
        .where(InsurancePolicy.patient_id == patient.id, InsurancePolicy.is_active.is_(True))
        .limit(1)
    )
    if not policy:
        return {"status": "skipped", "reason": "Demo patient has no active insurance policy."}

    denied_claim = _find_claim_by_note(db, patient, DENIED_NOTE)
    paid_claim = _find_claim_by_note(db, patient, PAID_NOTE)
    if denied_claim and paid_claim:
        return {
            "status": "already_seeded",
            "denied_claim": denied_claim.claim_number,
            "paid_claim": paid_claim.claim_number,
        }

    mri_visit_date = date(2026, 3, 10)
    mri_enc = db.scalar(select(Encounter).where(Encounter.patient_id == patient.id).limit(1))
    if not mri_enc:
        return {"status": "skipped", "reason": "Demo patient has no encounter."}

    result: dict = {"status": "seeded"}

    if not denied_claim:
        mri = _get_or_create_procedure(
            db,
            encounter=mri_enc,
            cpt="72148",
            description="MRI lumbar spine w/o contrast",
            charge=Decimal("450.00"),
            service_date=mri_visit_date,
        )
        db.commit()
        elig = verify_eligibility(
            db,
            patient_id=patient.id,
            insurance_policy_id=policy.id,
            encounter_id=mri_enc.id,
            service_date=mri_visit_date,
            scenario="ACTIVE",
            provider="MOCK_AVAILITY",
        )
        denied_claim = claims_service.submit_claim(
            db,
            patient_id=patient.id,
            encounter_id=mri_enc.id,
            eligibility_request_id=elig.id,
            procedure_ids=[mri.id],
            service_date=mri_visit_date,
            cpt_codes=[],
            diagnosis_codes=[],
            billed_amount=None,
            notes=DENIED_NOTE,
        )
        tracked = claims_service.track_claim_status_276(db, denied_claim.id)
        denial = tracked["claim"].denials[0]
        claims_service.create_appeal_from_denial(db, denial.id)
        result["denied_claim"] = denied_claim.claim_number
        result["denied_status"] = tracked["current_status"]

    if not paid_claim:
        follow_up = _get_or_create_encounter(
            db,
            patient,
            start=datetime(2026, 3, 17, 10, 0, tzinfo=timezone.utc),
            encounter_type="Outpatient Follow-up (Demo)",
            reason="Low back pain follow-up",
        )
        visit = _get_or_create_procedure(
            db,
            encounter=follow_up,
            cpt="99213",
            description="Office visit, established patient",
            charge=Decimal("185.00"),
            service_date=date(2026, 3, 17),
        )
        db.commit()
        elig = verify_eligibility(
            db,
            patient_id=patient.id,
            insurance_policy_id=policy.id,
            encounter_id=follow_up.id,
            service_date=date(2026, 3, 17),
            scenario="ACTIVE",
            provider="MOCK_AVAILITY",
        )
        paid_claim = claims_service.submit_claim(
            db,
            patient_id=patient.id,
            encounter_id=follow_up.id,
            eligibility_request_id=elig.id,
            procedure_ids=[visit.id],
            service_date=date(2026, 3, 17),
            cpt_codes=[],
            diagnosis_codes=[],
            billed_amount=None,
            notes=PAID_NOTE,
        )
        paid = claims_service.track_claim_status_276(db, paid_claim.id)
        result["paid_claim"] = paid_claim.claim_number
        result["paid_status"] = paid["current_status"]

    return result


def main() -> None:
    db = SessionLocal()
    try:
        print(seed_demo_claims(db))
    finally:
        db.close()


if __name__ == "__main__":
    main()

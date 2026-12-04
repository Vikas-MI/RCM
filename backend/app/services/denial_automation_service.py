from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.denial_automation import DenialAutomationCase


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


_PAYERS = ["Aetna Commercial", "BlueCross BlueShield", "UnitedHealthcare", "Cigna Health", "Humana Medicare"]
_PROVIDERS = ["Dr. Elena Vance, MD", "Dr. Marcus Sterling, MD", "Riverside Orthopedics", "Metro Imaging Center"]

_SCENARIOS = [
    ("Medical Necessity", "CO-50", "N115", "Medical necessity documentation missing for MRI lumbar spine", "Appeal", "72148", "M54.5", "450.00", "Denied"),
    ("Missing Prior Auth", "CO-197", "N30", "Precertification/authorization absent for outpatient surgery", "Appeal", "29881", "M23.21", "1850.00", "Appeal Recommended"),
    ("Incorrect Modifier", "CO-4", "N123", "Procedure code inconsistent with modifier or missing modifier 25", "Corrected Claim", "99214", "E11.9", "240.00", "Corrected Claim Recommended"),
    ("Missing Documentation", "CO-16", "M127", "Claim lacks supporting clinical progress notes", "Additional Documentation", "99215", "I10", "320.00", "Awaiting Documentation"),
    ("Duplicate Claim", "CO-18", "N522", "Exact duplicate claim/service submitted", "Manual Review", "99213", "J06.9", "165.00", "Denied"),
    ("Timely Filing", "CO-29", "N362", "The time limit for filing has expired", "Appeal", "93000", "R07.9", "190.00", "Appeal Drafted"),
    ("Coverage Inactive", "CO-27", "N30", "Expenses incurred after coverage terminated", "Manual Review", "99214", "Z00.00", "210.00", "Awaiting Human Approval"),
    ("Invalid CPT Code", "CO-11", "M51", "Diagnosis inconsistent with procedure code", "Corrected Claim", "70450", "R51.9", "520.00", "Appeal Submitted"),
    ("Coordination of Benefits", "CO-22", "N479", "Care may be covered by another payer per COB", "Additional Documentation", "99284", "S93.40", "680.00", "Appeal Approved"),
    ("Provider Credentialing", "CO-185", "N575", "Rendering provider not credentialed for date of service", "Manual Review", "99213", "M54.2", "175.00", "Appeal Rejected"),
]


def seed_30_synthetic_claims(db: Session) -> dict:
    if db.scalar(select(DenialAutomationCase).limit(1)):
        return {"seeded": 0, "note": "Already seeded"}

    created = 0
    for i in range(1, 31):
        sc = _SCENARIOS[(i - 1) % len(_SCENARIOS)]
        cat, carc, rarc, reason, rec, cpt, icd, billed_s, status = sc
        # Mix in Paid and Partially Paid and Submission Failed cases
        if i in (25, 26, 27, 28):
            status = "Paid"
        elif i == 29:
            status = "Partially Paid"
        elif i == 30:
            status = "Submission Failed"

        billed = Decimal(billed_s)
        paid = billed * Decimal("0.85") if status == "Paid" else (billed * Decimal("0.50") if status == "Partially Paid" else Decimal("0.00"))
        denied = Decimal("0.00") if status == "Paid" else (billed - paid)
        recovered = denied if status == "Appeal Approved" else Decimal("0.00")

        case = DenialAutomationCase(
            claim_number=f"RCM-2026-{1000 + i}",
            patient_name=f"Synthetic Patient {i:02d}",
            patient_id=f"SYN-PAT-{2000 + i}",
            payer_name=_PAYERS[i % len(_PAYERS)],
            provider_name=_PROVIDERS[i % len(_PROVIDERS)],
            service_date=f"2026-11-{(i % 28) + 1:02d}",
            icd10_codes=[icd],
            cpt_codes=[cpt],
            billed_amount=billed,
            allowed_amount=billed * Decimal("0.85"),
            paid_amount=paid,
            patient_responsibility=billed * Decimal("0.15") if status == "Paid" else Decimal("0.00"),
            denied_amount=denied,
            recovered_amount=recovered,
            status=status,
            denial_category=None if status == "Paid" else cat,
            carc_code=None if status == "Paid" else carc,
            rarc_code=None if status == "Paid" else rarc,
            denial_reason=None if status == "Paid" else reason,
            documents=[
                {
                    "id": f"doc-{i}-1",
                    "doc_type": "CMS-1500",
                    "filename": f"CMS1500_RCM_{1000+i}.pdf",
                    "confidence": 0.96,
                    "extracted": {"cpt": cpt, "icd10": icd, "billed": str(billed)},
                    "missing_fields": ["Prior Auth Number"] if cat == "Missing Prior Auth" else [],
                },
                {
                    "id": f"doc-{i}-2",
                    "doc_type": "ERA / 835",
                    "filename": f"ERA835_RCM_{1000+i}.pdf",
                    "confidence": 0.98,
                    "extracted": {"carc": carc, "rarc": rarc, "paid": str(paid)},
                    "missing_fields": [],
                },
            ],
            ai_analysis={
                "root_cause": f"{cat}: {reason}",
                "validity": "Potentially Incorrect" if rec == "Appeal" else "Requires Correction/Docs",
                "confidence": 0.91 if rec == "Appeal" else 0.84,
                "risk_level": "Low" if rec == "Appeal" else "Medium",
                "supporting_evidence": [f"CMS-1500 CPT {cpt} matches ICD-10 {icd}"],
                "missing_information": ["Clinical Progress Note"] if cat == "Missing Documentation" else [],
                "recommended_next_action": f"Proceed with {rec}",
            }
            if status != "Paid"
            else None,
            decision={
                "recommendation": rec,
                "reason": f"Based on CARC {carc} and attached evidence, {rec} is optimal.",
                "policy_ref": f"PAYER-POL-{carc}-2026",
                "overridden": False,
            }
            if status != "Paid"
            else None,
            appeal_letter=(
                f"Date: {_now()[:10]}\nTo: {_PAYERS[i % len(_PAYERS)]} Appeals Department\n"
                f"Re: Formal Appeal for Claim RCM-2026-{1000+i} (Patient: Synthetic Patient {i:02d})\n\n"
                f"Denial Code: {carc} / {rarc} — {reason}\n\n"
                f"Clinical Justification:\nSupported by CMS-1500 (CPT {cpt}, ICD-10 {icd}) and attached records.\n"
                f"Requested Action: Reconsider and remit ${denied} per policy PAYER-POL-{carc}-2026."
            )
            if status in ("Appeal Drafted", "Awaiting Human Approval", "Appeal Submitted", "Appeal Approved", "Appeal Rejected")
            else None,
            payer_response=(
                {"outcome": "Submission Timeout", "error_code": "PAYER-504", "classification": "Technical Failure", "retry_eligible": True}
                if status == "Submission Failed"
                else (
                    {"outcome": "Appeal Approved", "code": "APR-200", "classification": "Business Decision", "retry_eligible": False}
                    if status == "Appeal Approved"
                    else None
                )
            ),
            audit_logs=[{"time": _now(), "actor": "SYSTEM_SEED", "action": "CREATED", "detail": f"Initialized synthetic scenario ({status})"}],
        )
        db.add(case)
        created += 1
    db.commit()
    return {"seeded": created}


def _add_audit(case: DenialAutomationCase, actor: str, action: str, detail: str) -> None:
    logs = list(case.audit_logs or [])
    logs.append({"time": _now(), "actor": actor, "action": action, "detail": detail})
    case.audit_logs = logs


def _add_ai_log(case: DenialAutomationCase, stage: str, output_summary: str, confidence: float) -> None:
    logs = list(case.ai_logs or [])
    logs.append(
        {
            "time": _now(),
            "model": "Deterministic-RCM-AI-v1 (Mock)",
            "stage": stage,
            "summary": output_summary,
            "confidence": confidence,
        }
    )
    case.ai_logs = logs


def get_case(db: Session, case_id: str) -> DenialAutomationCase:
    c = db.get(DenialAutomationCase, case_id)
    if not c:
        raise HTTPException(404, "Claim case not found")
    return c


def upload_document(
    db: Session,
    case_id: str,
    *,
    doc_type: str,
    filename: str,
    notes: str | None = None,
) -> DenialAutomationCase:
    c = get_case(db, case_id)
    docs = list(c.documents or [])
    docs.append(
        {
            "id": f"doc-{uuid.uuid4().hex[:6]}",
            "doc_type": doc_type,
            "filename": filename,
            "confidence": 0.94,
            "extracted": {
                "patient": c.patient_name,
                "claim_number": c.claim_number,
                "cpt": c.cpt_codes,
                "icd10": c.icd10_codes,
                "notes": notes or "Verified clinical attachment",
            },
            "missing_fields": [],
        }
    )
    c.documents = docs
    _add_audit(c, "USER", "DOCUMENT_UPLOADED", f"Uploaded {doc_type}: {filename}")
    _add_ai_log(c, "DOCUMENT_EXTRACTION", f"Extracted fields from {filename} ({doc_type})", 0.94)
    db.commit()
    db.refresh(c)
    return c


def run_ai_analysis(db: Session, case_id: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    c.status = "Under AI Analysis"
    carc = c.carc_code or "CO-50"
    rarc = c.rarc_code or "N115"
    has_clinical = any(d.get("doc_type") in ("Clinical Notes", "Medical Records", "Prior Authorization") for d in (c.documents or []))
    rec = "Appeal" if (carc in ("CO-50", "CO-197", "CO-29") or has_clinical) else "Corrected Claim"
    if carc == "CO-16" and not has_clinical:
        rec = "Additional Documentation"

    c.ai_analysis = {
        "denial_category": c.denial_category or "Medical Necessity",
        "carc_code": carc,
        "rarc_code": rarc,
        "simple_english": f"Payer denied ${c.denied_amount} under {carc}: {c.denial_reason or 'Documentation review needed'}.",
        "root_cause": c.denial_reason or "Missing supporting documentation",
        "supporting_evidence": [f"{d['doc_type']}: {d['filename']}" for d in (c.documents or [])],
        "missing_information": [] if has_clinical else ["Clinical Progress Note / Prior Auth Attachment"],
        "recommended_next_action": f"Recommended workflow: {rec}",
        "confidence": 0.92 if has_clinical else 0.85,
        "risk_level": "Low" if rec == "Appeal" else "Medium",
    }
    c.decision = {
        "recommendation": rec,
        "reason": f"AI compared claim CPT {c.cpt_codes} & CARC {carc} against payer policy.",
        "policy_ref": f"PAYER-POL-{carc}-2026",
        "overridden": False,
    }
    c.status = "Appeal Recommended" if rec == "Appeal" else ("Corrected Claim Recommended" if rec == "Corrected Claim" else "Awaiting Documentation")
    _add_ai_log(c, "DENIAL_ANALYSIS", f"Classified {carc} -> {rec}", c.ai_analysis["confidence"])
    _add_audit(c, "AI_ENGINE", "AI_ANALYSIS_COMPLETE", f"Recommended {rec} (confidence {c.ai_analysis['confidence']})")
    db.commit()
    db.refresh(c)
    return c


def draft_ai_appeal(db: Session, case_id: str, custom_letter: str | None = None) -> DenialAutomationCase:
    c = get_case(db, case_id)
    if custom_letter is not None:
        c.appeal_letter = custom_letter
        c.status = "Awaiting Human Approval"
        _add_audit(c, "USER", "APPEAL_EDITED", "Appeal letter manually edited and queued for human review.")
    else:
        cites = ", ".join(f"{d['doc_type']} ({d['filename']})" for d in (c.documents or []))
        missing = ", ".join((c.ai_analysis or {}).get("missing_information", [])) or "None"
        c.appeal_letter = (
            f"[SIMULATED APPEAL LETTER — DEMO ONLY]\n"
            f"Provider: {c.provider_name}\n"
            f"Patient: {c.patient_name} ({c.patient_id}) | Claim: {c.claim_number} | DOS: {c.service_date}\n"
            f"Payer: {c.payer_name}\n\n"
            f"1. Denial Reference: CARC {c.carc_code or 'CO-50'} / RARC {c.rarc_code or 'N115'} — {c.denial_reason}\n"
            f"2. Why Denial Is Incorrect: CPT {c.cpt_codes} with ICD-10 {c.icd10_codes} meets medical necessity.\n"
            f"3. Supporting Evidence Cited: {cites}\n"
            f"4. Missing Evidence Flagged: {missing}\n"
            f"5. Requested Action: Overturn denial and remit ${c.denied_amount}."
        )
        c.status = "Awaiting Human Approval"
        _add_ai_log(c, "APPEAL_GENERATION", "Generated 5-section appeal letter with document citations", 0.93)
        _add_audit(c, "AI_ENGINE", "APPEAL_DRAFTED", "Drafted AI appeal letter and routed to Human Review Queue.")
    db.commit()
    db.refresh(c)
    return c


def human_review(
    db: Session,
    case_id: str,
    *,
    reviewer_id: str,
    decision: str,
    comments: str,
    edited_letter: str | None = None,
) -> DenialAutomationCase:
    c = get_case(db, case_id)
    if edited_letter:
        c.appeal_letter = edited_letter
    c.human_review = {
        "reviewer_id": reviewer_id,
        "decision": decision,
        "comments": comments,
        "reviewed_at": _now(),
    }
    if decision in ("APPROVE", "EDIT_AND_APPROVE"):
        c.status = "Approved for Submission"
    elif decision == "REJECT":
        c.status = "Rejected by Reviewer"
    elif decision == "REQUEST_DOCS":
        c.status = "Awaiting Documentation"
    elif decision == "SEND_BACK_TO_AI":
        c.status = "Under AI Analysis"
    else:
        c.status = "Awaiting Human Approval"

    _add_audit(c, reviewer_id, f"HUMAN_REVIEW_{decision}", comments or f"Reviewer decision: {decision}")
    db.commit()
    db.refresh(c)
    return c


def submit_to_mock_payer(
    db: Session,
    case_id: str,
    *,
    channel: str = "Electronic",
    simulate_outcome: str = "Appeal Approved",
) -> DenialAutomationCase:
    c = get_case(db, case_id)
    if c.status not in ("Approved for Submission", "Submission Failed"):
        raise HTTPException(400, "Mandatory human approval is required before submission.")

    sub_id = f"SUB-{uuid.uuid4().hex[:8].upper()}"
    idem_key = f"{c.claim_number}-ATTEMPT-{c.retry_count + 1}"
    c.submission = {
        "submission_id": sub_id,
        "payer_ref": f"PAYER-REF-{uuid.uuid4().hex[:6].upper()}",
        "channel": channel,
        "idempotency_key": idem_key,
        "submitted_at": _now(),
    }

    technical_failures = {
        "Submission Timeout": ("PAYER-504", "Technical Failure", "Mock payer endpoint timed out", "Retry with exponential backoff", True),
        "Payer System Unavailable": ("PAYER-503", "Technical Failure", "Mock payer gateway maintenance", "Retry when gateway recovers", True),
        "Missing Attachment": ("ERR-ATT-400", "Business/Package Error", "Required clinical attachment missing", "Upload medical record and re-approve", False),
        "Invalid Claim Reference": ("ERR-CLM-404", "Validation Error", "Claim reference mismatch", "Verify claim number and resubmit", False),
    }

    if simulate_outcome in technical_failures:
        code, cls, root, action, retry_ok = technical_failures[simulate_outcome]
        c.payer_response = {
            "outcome": simulate_outcome,
            "error_code": code,
            "classification": cls,
            "root_cause": root,
            "recommended_action": action,
            "retry_eligible": retry_ok,
        }
        c.status = "Submission Failed"
    elif simulate_outcome == "Appeal Approved":
        c.payer_response = {"outcome": "Appeal Approved", "code": "APR-200", "classification": "Business Decision", "retry_eligible": False}
        c.recovered_amount = c.denied_amount
        c.status = "Appeal Approved"
    elif simulate_outcome == "Appeal Partially Approved":
        c.payer_response = {"outcome": "Appeal Partially Approved", "code": "APR-206", "classification": "Business Decision", "retry_eligible": False}
        c.recovered_amount = (c.denied_amount * Decimal("0.50")).quantize(Decimal("0.01"))
        c.status = "Appeal Partially Approved"
    elif simulate_outcome == "Appeal Rejected":
        c.payer_response = {
            "outcome": "Appeal Rejected",
            "error_code": "REJ-301",
            "classification": "Business Rejection",
            "root_cause": "Supporting evidence did not satisfy payer medical policy",
            "recommended_action": "Attach additional clinical records and route to human review",
            "retry_eligible": False,
        }
        c.status = "Appeal Rejected"
    else:
        c.payer_response = {"outcome": simulate_outcome, "code": "PND-102", "classification": "Pending", "retry_eligible": False}
        c.status = "Appeal Pending"

    _add_audit(c, "PAYER_SIMULATOR", "APPEAL_SUBMITTED", f"{channel} submission {sub_id} -> {simulate_outcome}")
    db.commit()
    db.refresh(c)
    return c


def retry_technical_failure(db: Session, case_id: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    if not (c.payer_response or {}).get("retry_eligible"):
        raise HTTPException(400, "Only eligible technical failures can be auto-retried. Business rejections require human review.")
    if c.retry_count >= c.max_retries:
        raise HTTPException(400, "Maximum retry limit reached.")

    c.retry_count += 1
    hist = list(c.retry_history or [])
    hist.append({"attempt": c.retry_count, "backoff_sec": 2 ** c.retry_count, "time": _now(), "result": "Appeal Approved"})
    c.retry_history = hist
    c.payer_response = {"outcome": "Appeal Approved", "code": "APR-200", "classification": "Recovered via Retry", "retry_eligible": False}
    c.recovered_amount = c.denied_amount
    c.status = "Appeal Approved"
    _add_audit(c, "RETRY_ENGINE", "RETRY_SUCCEEDED", f"Attempt #{c.retry_count} succeeded -> Appeal Approved")
    db.commit()
    db.refresh(c)
    return c


def compute_dashboard(db: Session) -> dict:
    cases = list(db.scalars(select(DenialAutomationCase)).all())
    total = len(cases)
    paid = sum(1 for c in cases if c.status == "Paid")
    denied = sum(1 for c in cases if c.status in ("Denied", "Under AI Analysis", "Appeal Recommended", "Corrected Claim Recommended", "Awaiting Documentation"))
    awaiting_human = sum(1 for c in cases if c.status == "Awaiting Human Approval")
    approved = sum(1 for c in cases if c.status in ("Appeal Approved", "Appeal Partially Approved"))
    rejected = sum(1 for c in cases if c.status == "Appeal Rejected")
    failed = sum(1 for c in cases if c.status == "Submission Failed")

    total_denied_amt = sum((c.denied_amount or Decimal("0")) for c in cases)
    recovered_amt = sum((c.recovered_amount or Decimal("0")) for c in cases)
    decided = approved + rejected
    appeal_rate = round((approved / decided) * 100, 1) if decided else 0.0

    by_payer: dict[str, int] = {}
    by_reason: dict[str, int] = {}
    for c in cases:
        by_payer[c.payer_name] = by_payer.get(c.payer_name, 0) + 1
        if c.denial_category:
            by_reason[c.denial_category] = by_reason.get(c.denial_category, 0) + 1

    return {
        "total_claims": total,
        "paid_claims": paid,
        "denied_claims": denied,
        "awaiting_human_approval": awaiting_human,
        "appeals_approved": approved,
        "appeals_rejected": rejected,
        "failed_submissions": failed,
        "total_denied_amount": float(total_denied_amt),
        "actual_recovered_amount": float(recovered_amt),
        "appeal_success_rate": appeal_rate,
        "kpi_target_percent": 98.0,
        "by_payer": by_payer,
        "by_reason": by_reason,
    }


# ── Extended Full-Lifecycle Functions (Create -> Scrub -> Submit -> Adjudicate -> Corrected Claim -> Payment/Close -> 15 Scenarios) ──

DEMO_SCENARIOS = [
    {"id": 1, "title": "Clean claim → accepted → fully paid", "category": "Clean", "carc": None, "cpt": "99213", "icd": "Z00.00", "billed": "185.00", "outcome": "Paid"},
    {"id": 2, "title": "Clean claim → accepted → partially paid", "category": "Partial", "carc": "CO-45", "cpt": "99214", "icd": "I10", "billed": "240.00", "outcome": "Partially Paid"},
    {"id": 3, "title": "Claim → missing authorization denial → corrected documentation → appeal", "category": "Missing Prior Auth", "carc": "CO-197", "cpt": "29881", "icd": "M23.21", "billed": "1850.00", "outcome": "Denied"},
    {"id": 4, "title": "Claim → incorrect CPT → corrected claim → accepted", "category": "Incorrect Modifier", "carc": "CO-4", "cpt": "99214", "icd": "E11.9", "billed": "240.00", "outcome": "Denied"},
    {"id": 5, "title": "Claim → medical necessity denial → AI evidence analysis → appeal", "category": "Medical Necessity", "carc": "CO-50", "cpt": "72148", "icd": "M54.5", "billed": "450.00", "outcome": "Denied"},
    {"id": 6, "title": "Claim → missing clinical records → document collection → appeal", "category": "Missing Documentation", "carc": "CO-16", "cpt": "99215", "icd": "I10", "billed": "320.00", "outcome": "Denied"},
    {"id": 7, "title": "Claim → duplicate claim rejection", "category": "Duplicate Claim", "carc": "CO-18", "cpt": "99213", "icd": "J06.9", "billed": "165.00", "outcome": "Denied"},
    {"id": 8, "title": "Claim → inactive insurance denial", "category": "Coverage Inactive", "carc": "CO-27", "cpt": "99214", "icd": "Z00.00", "billed": "210.00", "outcome": "Denied"},
    {"id": 9, "title": "Claim → invalid patient/member information → corrected claim", "category": "Invalid CPT Code", "carc": "CO-11", "cpt": "70450", "icd": "R51.9", "billed": "520.00", "outcome": "Denied"},
    {"id": 10, "title": "Claim → timely filing denial → valid/invalid appeal assessment", "category": "Timely Filing", "carc": "CO-29", "cpt": "93000", "icd": "R07.9", "billed": "190.00", "outcome": "Denied"},
    {"id": 11, "title": "Claim → technical submission timeout → successful retry", "category": "Medical Necessity", "carc": "CO-50", "cpt": "72148", "icd": "M54.5", "billed": "450.00", "outcome": "Submission Failed"},
    {"id": 12, "title": "Appeal → missing attachment failure → corrected submission", "category": "Missing Documentation", "carc": "CO-16", "cpt": "99215", "icd": "I10", "billed": "320.00", "outcome": "Denied"},
    {"id": 13, "title": "Appeal → approved → additional payment received", "category": "Coordination of Benefits", "carc": "CO-22", "cpt": "99284", "icd": "S93.40", "billed": "680.00", "outcome": "Appeal Approved"},
    {"id": 14, "title": "Appeal → rejected → secondary review", "category": "Provider Credentialing", "carc": "CO-185", "cpt": "99213", "icd": "M54.2", "billed": "175.00", "outcome": "Appeal Rejected"},
    {"id": 15, "title": "Claim → multiple denial reasons → AI analysis → human decision", "category": "Medical Necessity", "carc": "CO-50", "cpt": "72148", "icd": "M54.5", "billed": "450.00", "outcome": "Denied"},
]


def create_new_claim(
    db: Session,
    *,
    patient_name: str,
    patient_id: str,
    payer_name: str,
    provider_name: str,
    service_date: str,
    icd10_codes: list[str],
    cpt_codes: list[str],
    billed_amount: Decimal,
) -> DenialAutomationCase:
    c = DenialAutomationCase(
        claim_number=f"RCM-NEW-{uuid.uuid4().hex[:6].upper()}",
        patient_name=patient_name,
        patient_id=patient_id,
        payer_name=payer_name,
        provider_name=provider_name,
        service_date=service_date,
        icd10_codes=icd10_codes,
        cpt_codes=cpt_codes,
        billed_amount=billed_amount,
        allowed_amount=billed_amount * Decimal("0.85"),
        status="Draft",
        documents=[
            {
                "id": f"doc-{uuid.uuid4().hex[:6]}",
                "doc_type": "CMS-1500",
                "filename": f"CMS1500_{patient_id}.pdf",
                "confidence": 0.97,
                "extracted": {"cpt": cpt_codes, "icd10": icd10_codes, "billed": str(billed_amount)},
                "missing_fields": [],
            }
        ],
        audit_logs=[{"time": _now(), "actor": "USER", "action": "CLAIM_CREATED", "detail": f"Created Draft claim for {patient_name}"}],
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


def scrub_claim(db: Session, case_id: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    passed = ["Patient demographics verified", "Payer ID mapped", "NPI format valid (10 digits)"]
    failed = []
    if not c.icd10_codes:
        failed.append("Missing ICD-10 diagnosis code")
    if not c.cpt_codes:
        failed.append("Missing CPT procedure code")
    if (c.billed_amount or Decimal("0")) <= 0:
        failed.append("Billed amount must be > $0.00")

    c.status = "Ready for Submission" if not failed else "Draft"
    c.ai_analysis = {
        "scrub_passed": passed,
        "scrub_failed": failed,
        "warnings": ["Verify modifier 25 if E/M billed with procedure"] if "99214" in (c.cpt_codes or []) else [],
        "confidence": 0.98 if not failed else 0.60,
    }
    _add_audit(c, "SCRUB_ENGINE", "CLAIM_SCRUBBED", f"Passed: {len(passed)}, Failed: {len(failed)}")
    db.commit()
    db.refresh(c)
    return c


def submit_initial_claim(db: Session, case_id: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    sub_id = f"SUB-{uuid.uuid4().hex[:8].upper()}"
    c.submission = {
        "submission_id": sub_id,
        "clearinghouse_ref": f"CH-{uuid.uuid4().hex[:6].upper()}",
        "payer_control_number": f"PCN-{uuid.uuid4().hex[:8].upper()}",
        "channel": "Electronic 837P",
        "submitted_at": _now(),
    }
    c.status = "Submitted"
    _add_audit(c, "CLEARINGHOUSE", "CLAIM_SUBMITTED", f"Submitted {c.claim_number} (Ref: {sub_id})")
    db.commit()
    db.refresh(c)
    return c


def adjudicate_claim(db: Session, case_id: str, *, outcome: str = "Denied", carc: str = "CO-50") -> DenialAutomationCase:
    c = get_case(db, case_id)
    billed = c.billed_amount or Decimal("0.00")
    if outcome == "Paid":
        c.paid_amount = (billed * Decimal("0.85")).quantize(Decimal("0.01"))
        c.patient_responsibility = (billed * Decimal("0.15")).quantize(Decimal("0.01"))
        c.denied_amount = Decimal("0.00")
        c.status = "Paid"
    elif outcome == "Partially Paid":
        c.paid_amount = (billed * Decimal("0.50")).quantize(Decimal("0.01"))
        c.denied_amount = billed - c.paid_amount
        c.status = "Partially Paid"
    else:
        c.paid_amount = Decimal("0.00")
        c.denied_amount = billed
        c.carc_code = carc
        c.rarc_code = "N115"
        c.denial_category = "Medical Necessity" if carc == "CO-50" else "Payer Adjudication Denial"
        c.denial_reason = f"Simulated payer adjudication denial ({carc})"
        c.status = "Denied"

    _add_audit(c, "PAYER_ADJUDICATION", f"ADJUDICATED_{outcome.upper().replace(' ', '_')}", f"ERA/835 generated: Paid ${c.paid_amount}, Denied ${c.denied_amount}")
    db.commit()
    db.refresh(c)
    return c


def create_corrected_claim(db: Session, case_id: str, *, corrected_cpt: str, reason: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    orig_cpts = list(c.cpt_codes or [])
    c.cpt_codes = [corrected_cpt.strip()]
    c.status = "Awaiting Human Approval"
    c.decision = {
        "recommendation": "Corrected Claim",
        "reason": reason,
        "original_cpt": orig_cpts,
        "corrected_cpt": [corrected_cpt.strip()],
        "frequency_code": "7 - Replacement of Prior Claim",
    }
    _add_audit(c, "CORRECTED_CLAIM", "CORRECTED_CLAIM_CREATED", f"Replaced CPT {orig_cpts} -> [{corrected_cpt}] ({reason}); queued for Human Approval")
    db.commit()
    db.refresh(c)
    return c


def post_payment_and_close(db: Session, case_id: str) -> DenialAutomationCase:
    c = get_case(db, case_id)
    c.recovered_amount = c.denied_amount or Decimal("0.00")
    c.paid_amount = (c.paid_amount or Decimal("0.00")) + c.recovered_amount
    c.status = "Closed"
    _add_audit(c, "RECONCILIATION", "PAYMENT_POSTED_AND_CLOSED", f"Posted ERA/835 settlement (${c.recovered_amount} recovered). Claim Closed.")
    db.commit()
    db.refresh(c)
    return c


def run_demo_scenario(db: Session, scenario_id: int) -> DenialAutomationCase:
    sc = next((s for s in DEMO_SCENARIOS if s["id"] == scenario_id), DEMO_SCENARIOS[0])
    c = create_new_claim(
        db,
        patient_name=f"Scenario {sc['id']:02d} Patient",
        patient_id=f"SCN-PAT-{sc['id']:03d}",
        payer_name="Aetna Commercial",
        provider_name="Dr. Elena Vance, MD",
        service_date="2026-12-01",
        icd10_codes=[sc["icd"]],
        cpt_codes=[sc["cpt"]],
        billed_amount=Decimal(sc["billed"]),
    )
    scrub_claim(db, c.id)
    submit_initial_claim(db, c.id)
    if sc["outcome"] == "Paid":
        return adjudicate_claim(db, c.id, outcome="Paid")
    if sc["outcome"] == "Partially Paid":
        return adjudicate_claim(db, c.id, outcome="Partially Paid", carc="CO-45")
    adjudicate_claim(db, c.id, outcome="Denied", carc=sc["carc"] or "CO-50")
    return run_ai_analysis(db, c.id)

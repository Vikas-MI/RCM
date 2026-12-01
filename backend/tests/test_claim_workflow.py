"""End-to-end claim workflow: encounter → procedure → eligibility → claim → status → appeal.

Runs against the configured PostgreSQL database (same as the other API tests).
All payers / clearinghouse responses are simulated.
"""

from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.core.database import SessionLocal
from app.main import app
from app.models import Appeal, Claim, ClaimStatusEvent, Denial, Procedure

client = TestClient(app)
SERVICE_DATE = "2026-12-01"

# Rows created by the current test, removed after it finishes.
_created_claim_ids: list[str] = []
_created_procedure_ids: list[str] = []


@pytest.fixture(autouse=True)
def _remove_test_rows():
    yield
    db = SessionLocal()
    try:
        claim_ids = [UUID(i) for i in _created_claim_ids]
        if claim_ids:
            db.execute(delete(ClaimStatusEvent).where(ClaimStatusEvent.claim_id.in_(claim_ids)))
            db.execute(delete(Appeal).where(Appeal.claim_id.in_(claim_ids)))
            db.execute(delete(Denial).where(Denial.claim_id.in_(claim_ids)))
            db.execute(delete(Claim).where(Claim.id.in_(claim_ids)))
        proc_ids = [UUID(i) for i in _created_procedure_ids]
        if proc_ids:
            db.execute(delete(Procedure).where(Procedure.id.in_(proc_ids)))
        db.commit()
    finally:
        db.close()
        _created_claim_ids.clear()
        _created_procedure_ids.clear()


def _patient_with_policy_and_encounter():
    patients = client.get("/api/patients?limit=50").json()["items"]
    for p in patients:
        policies = client.get(f"/api/patients/{p['id']}/insurance").json()["items"]
        encounters = client.get(f"/api/patients/{p['id']}/encounters").json()["items"]
        if policies and encounters:
            return p, policies[0], encounters[0]
    raise AssertionError("Need a seeded patient with an insurance policy and an encounter")


def _verify(patient_id: str, policy_id: str, scenario: str) -> dict:
    res = client.post(
        "/api/eligibility/verify",
        json={
            "patient_id": patient_id,
            "insurance_policy_id": policy_id,
            "service_date": SERVICE_DATE,
            "scenario": scenario,
            "provider": "MOCK_AVAILITY",
        },
    )
    assert res.status_code == 200, res.text
    return res.json()


def _add_procedure(encounter_id: str, cpt: str, charge: str) -> dict:
    res = client.post(
        f"/api/encounters/{encounter_id}/procedures",
        json={"cpt_code": cpt, "icd10_codes": ["M54.5"], "units": 1, "charge": charge},
    )
    assert res.status_code == 201, res.text
    _created_procedure_ids.append(res.json()["id"])
    return res.json()


def _submit(patient_id: str, encounter_id: str, procedure_ids: list[str], **extra):
    res = client.post(
        "/api/claims/submit",
        json={
            "patient_id": patient_id,
            "encounter_id": encounter_id,
            "service_date": SERVICE_DATE,
            "procedure_ids": procedure_ids,
            **extra,
        },
    )
    if res.status_code == 201:
        _created_claim_ids.append(res.json()["id"])
    return res


def test_claim_blocked_without_active_eligibility():
    patient, policy, encounter = _patient_with_policy_and_encounter()
    _verify(patient["id"], policy["id"], "INACTIVE")
    proc = _add_procedure(encounter["id"], "99213", "185.00")

    res = _submit(patient["id"], encounter["id"], [proc["id"]])
    assert res.status_code == 409
    assert "not ACTIVE" in res.json()["detail"]


def test_full_claim_denial_appeal_lost_flow():
    patient, policy, encounter = _patient_with_policy_and_encounter()

    # 1. Encounter exists; 2. procedure recorded against it
    proc = _add_procedure(encounter["id"], "72148", "450.00")
    assert proc["encounter_id"] == encounter["id"]

    # 3. Eligibility verified ACTIVE
    elig = _verify(patient["id"], policy["id"], "ACTIVE")
    assert elig["request_status"] == "ACTIVE"

    # 4. Claim built from the procedure and linked to the eligibility check
    res = _submit(patient["id"], encounter["id"], [proc["id"]])
    assert res.status_code == 201, res.text
    claim = res.json()
    assert claim["cpt_codes"] == ["72148"]
    assert claim["billed_amount"] == "450.00"
    assert claim["eligibility_request_id"] == elig["id"]
    assert claim["claim_status"] == "submitted"
    assert [e["new_status"] for e in claim["status_events"]] == ["submitted"]

    # 5. Track 276/277 → CPT 72148 is denied (CO-50)
    tracked = client.post(f"/api/claims/{claim['id']}/track-status").json()
    assert tracked["current_status"] == "denied"
    denial_id = tracked["claim"]["denials"][0]["id"]

    # 6. Draft appeal (claim status unchanged until submitted)
    appeal = client.post(f"/api/denials/{denial_id}/appeal").json()
    assert appeal["appeal_status"] == "draft"
    assert "Appeal of claim" in appeal["appeal_letter"]

    # 7. Submit appeal → claim moves to appeal_submitted; resubmitting is refused
    sent = client.post(f"/api/appeals/{appeal['id']}/submit").json()
    assert sent["appeal_status"] == "submitted"
    assert client.post(f"/api/appeals/{appeal['id']}/submit").status_code == 409

    pending = client.post(f"/api/claims/{claim['id']}/track-status").json()
    assert pending["current_status"] == "appeal_submitted"
    assert pending["stc_code"] == "P1:12"

    # 8. Payer decision: lost → final denial
    lost = client.post(f"/api/appeals/{appeal['id']}/outcome", json={"outcome": "lost"}).json()
    assert lost["appeal_status"] == "lost"
    final = client.post(f"/api/claims/{claim['id']}/track-status").json()
    assert final["current_status"] == "appeal_lost"
    assert final["stc_description"] == "Final denial — appeal lost"

    # 9. Timeline records every change
    statuses = [e["new_status"] for e in final["claim"]["status_events"]]
    assert statuses[:2] == ["submitted", "denied"]
    assert "appeal_submitted" in statuses and statuses[-1] == "appeal_lost"


def test_full_claim_appeal_won_marks_paid():
    patient, policy, encounter = _patient_with_policy_and_encounter()
    proc = _add_procedure(encounter["id"], "72148", "500.00")
    _verify(patient["id"], policy["id"], "ACTIVE")
    claim = _submit(patient["id"], encounter["id"], [proc["id"]]).json()

    denied = client.post(f"/api/claims/{claim['id']}/track-status").json()
    denial_id = denied["claim"]["denials"][0]["id"]
    appeal = client.post(f"/api/denials/{denial_id}/appeal").json()
    client.post(f"/api/appeals/{appeal['id']}/submit")

    won = client.post(f"/api/appeals/{appeal['id']}/outcome", json={"outcome": "won"}).json()
    assert won["appeal_status"] == "won"
    assert won["outcome_at"] is not None

    paid = client.post(f"/api/claims/{claim['id']}/track-status").json()
    assert paid["current_status"] == "paid"
    assert paid["paid_amount"] == "400.00"  # 80% of 500.00
    assert paid["claim"]["status_events"][-1]["new_status"] == "paid"


def test_outcome_requires_submitted_appeal():
    patient, policy, encounter = _patient_with_policy_and_encounter()
    proc = _add_procedure(encounter["id"], "72148", "300.00")
    _verify(patient["id"], policy["id"], "ACTIVE")
    claim = _submit(patient["id"], encounter["id"], [proc["id"]]).json()
    denied = client.post(f"/api/claims/{claim['id']}/track-status").json()
    appeal = client.post(f"/api/denials/{denied['claim']['denials'][0]['id']}/appeal").json()

    res = client.post(f"/api/appeals/{appeal['id']}/outcome", json={"outcome": "won"})
    assert res.status_code == 409

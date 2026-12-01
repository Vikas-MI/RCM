from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_capstone_ehr_sources():
    """Task 1: Verify EHR Sources list Epic FHIR as active live API."""
    res = client.get("/api/ehr/sources")
    assert res.status_code == 200
    data = res.json()
    epic = next((s for s in data["sources"] if s["id"] == "epic"), None)
    assert epic is not None
    assert epic["live"] is True
    assert "Epic" in epic["note"]


def test_capstone_availity_payers():
    """Task 3: Retrieve supported payer information and Availity payer identifiers."""
    res = client.get("/api/availity/payers")
    assert res.status_code == 200
    data = res.json()
    assert "payers" in data
    assert len(data["payers"]) >= 5
    payer_ids = [p["availity_payer_id"] for p in data["payers"]]
    assert "AVAIL-ACME-001" in payer_ids
    assert "AVAIL-MERCYCARE-001" in payer_ids


def test_capstone_payer_mappings_sync():
    """Task 2 & 3: Map insurance providers to Availity Payer IDs in PostgreSQL."""
    sync_res = client.post("/api/availity/payers/sync-mappings")
    assert sync_res.status_code == 200

    list_res = client.get("/api/payer-mappings")
    assert list_res.status_code == 200
    mappings = list_res.json()
    assert len(mappings) > 0
    availity_ids = [m["external_payer_identifier"] for m in mappings if m["mapping_source"] == "MOCK_AVAILITY"]
    assert "AVAIL-ACME-001" in availity_ids
    assert "AVAIL-MERCYCARE-001" in availity_ids


def test_capstone_patient_and_encounter_external_ids():
    """Task 1 & 2: Patient and encounter records maintain external EHR IDs."""
    patients_res = client.get("/api/patients?limit=5")
    assert patients_res.status_code == 200
    patients_data = patients_res.json()
    assert patients_data["total"] > 0
    sample_patient = patients_data["items"][0]
    assert sample_patient["external_ehr_patient_id"] is not None

    encounters_res = client.get("/api/encounters?limit=5")
    assert encounters_res.status_code == 200
    encounters_data = encounters_res.json()
    assert encounters_data["total"] > 0
    sample_enc = encounters_data["items"][0]
    assert sample_enc["external_ehr_encounter_id"] is not None


def test_capstone_eligibility_verification_and_history():
    """Task 2, 4, 5: Initiate verification, receive benefits, store response and history."""
    # Retrieve a patient with insurance
    patients_res = client.get("/api/patients?limit=20")
    patients = patients_res.json()["items"]
    
    target_patient = None
    target_policy = None
    for p in patients:
        ins_res = client.get(f"/api/patients/{p['id']}/insurance")
        ins_data = ins_res.json()
        if ins_data.get("items"):
            target_patient = p
            target_policy = ins_data["items"][0]
            break

    assert target_patient is not None
    assert target_policy is not None

    enc_res = client.get(f"/api/patients/{target_patient['id']}/encounters")
    enc_items = enc_res.json().get("items", [])
    enc_id = enc_items[0]["id"] if enc_items else None

    # Verify eligibility via Availity endpoint
    verify_payload = {
        "patient_id": target_patient["id"],
        "insurance_policy_id": target_policy["id"],
        "encounter_id": enc_id,
        "service_date": "2026-03-15",
        "scenario": "ACTIVE",
    }
    verify_res = client.post("/api/availity/eligibility/verify", json=verify_payload)
    assert verify_res.status_code == 200
    resp_data = verify_res.json()
    assert resp_data["request_status"] == "ACTIVE"
    assert resp_data["response"] is not None
    resp = resp_data["response"]
    assert resp["eligibility_status"] == "ACTIVE"
    assert resp["copay"] is not None
    assert resp["deductible"] is not None
    assert resp["deductible_remaining"] is not None
    assert resp["coinsurance"] is not None

    # Check that verification history record was written
    hist_res = client.get(f"/api/patients/{target_patient['id']}/eligibility-history")
    assert hist_res.status_code == 200
    history = hist_res.json()
    assert len(history) > 0
    assert history[0]["current_status"] == "ACTIVE"


def test_capstone_live_claims_sync():
    """Verify Claims list endpoint returns valid structure without seeded mock claims."""
    claims_res = client.get("/api/claims")
    assert claims_res.status_code == 200
    claims_data = claims_res.json()
    assert isinstance(claims_data["items"], list)
    assert claims_data["total"] >= 0


def test_capstone_live_documents_sync():
    """Verify HealthcareDocuments list endpoint returns valid structure."""
    docs_res = client.get("/api/documents")
    assert docs_res.status_code == 200
    docs_data = docs_res.json()
    assert isinstance(docs_data["items"], list)
    assert docs_data["total"] >= 0


def test_capstone_live_eligibility_verification():
    """Verify Availity Live CoverageEligibilityResponse verification flow."""
    # Find a patient and policy
    patients_res = client.get("/api/patients")
    assert patients_res.status_code == 200
    patients = patients_res.json()["items"]
    assert len(patients) > 0
    patient = patients[0]

    policies_res = client.get("/api/insurance")
    assert policies_res.status_code == 200
    policies = policies_res.json()["items"]
    policy = next((p for p in policies if p["patient_id"] == patient["id"]), None)
    if not policy and policies:
        policy = policies[0]
        patient_id = policy["patient_id"]
    else:
        patient_id = patient["id"]

    verify_res = client.post(
        "/api/eligibility/verify",
        json={
            "patient_id": patient_id,
            "insurance_policy_id": policy["id"],
            "service_date": "2026-11-30",
            "provider": "AVAILITY_LIVE",
        },
    )
    assert verify_res.status_code == 200
    data = verify_res.json()
    assert data["response"]["source"] in {"AVAILITY_LIVE_API", "MOCK_AVAILITY"}
    assert data["request_status"] == "ACTIVE"
    assert data["response"]["eligibility_status"] == "ACTIVE"


def test_capstone_live_policy_corpus_and_rag():
    """Verify live HAPI FHIR PlanDefinition ingestion in Policy Copilot corpus and RAG."""
    corpus_res = client.get("/api/policy/corpus")
    assert corpus_res.status_code == 200
    corpus_data = corpus_res.json()
    assert len(corpus_data["chunks"]) > 0
    fhir_chunk = next((c for c in corpus_data["chunks"] if c.get("source") == "LIVE_HAPI_FHIR"), None)
    assert fhir_chunk is not None
    assert "url" in fhir_chunk

    ask_res = client.post(
        "/api/policy/ask",
        json={"question": "What is the routine child visit care plan?", "top_k": 3},
    )
    assert ask_res.status_code == 200
    ask_data = ask_res.json()
    assert len(ask_data["citations"]) > 0
    assert any(c.get("source") == "LIVE_HAPI_FHIR" for c in ask_data["citations"])


def test_capstone_availity_live_eligibility():
    """Verify Availity status and live Availity Coverages API verification flow."""
    status_res = client.get("/api/availity/status")
    assert status_res.status_code == 200
    status_data = status_res.json()
    assert "configured_credentials" in status_data

    policies = client.get("/api/insurance").json()["items"]
    assert len(policies) > 0
    policy = policies[0]

    verify_res = client.post(
        "/api/eligibility/verify",
        json={
            "patient_id": policy["patient_id"],
            "insurance_policy_id": policy["id"],
            "service_date": "2026-12-01",
            "scenario": "ACTIVE",
            "provider": "AVAILITY_LIVE",
        },
    )
    assert verify_res.status_code == 200
    data = verify_res.json()
    assert data["request_status"] == "ACTIVE"
    if status_data["configured_credentials"]:
        assert data["response"]["source"] == "AVAILITY_LIVE_API"
        assert data["response"]["benefits"]["source"] == "AVAILITY_LIVE_API"
    else:
        assert data["response"]["source"] == "MOCK_AVAILITY"


def test_capstone_epic_status_and_jwks():
    """Verify Epic on FHIR status and JWKS endpoints."""
    st_res = client.get("/api/ehr/epic/status")
    assert st_res.status_code == 200
    st = st_res.json()
    assert "configured" in st
    assert "has_private_key" in st
    assert st["has_private_key"] is True
    assert "fhir.epic.com" in st["fhir_base_url"]

    jwks_res = client.get("/api/ehr/epic/jwks.json")
    assert jwks_res.status_code == 200
    jwks = jwks_res.json()
    assert len(jwks.get("keys", [])) == 1
    assert jwks["keys"][0]["alg"] == "RS384"

    if st["live"]:
        sync_res = client.post("/api/ehr/epic/sync/all?mock_only=false")
        assert sync_res.status_code == 200
        sync_data = sync_res.json()
        assert sync_data["mode"] == "LIVE"
        assert sync_data["patients"]["source"] == "EPIC_FHIR"


"""EHR sync endpoints — Epic / Oracle Health / HAPI (mock when no credentials)."""

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.integrations.ehr.epic_adapter import EpicFHIRAdapter
from app.integrations.ehr.factory import VALID_SOURCES, get_ehr_adapter
from app.services import sync_service

router = APIRouter(prefix="/ehr", tags=["ehr"])

_DISCLAIMER = (
    "Simulated EHR integration for POC. Not live Epic, Oracle Health, or credentialed HAPI."
)


@router.get("/epic/status")
def epic_status():
    adapter = EpicFHIRAdapter()
    return {
        "configured": adapter.is_configured,
        "has_private_key": adapter.has_private_key,
        "has_smart_session": adapter.has_smart_session,
        "live": adapter.is_live,
        "fhir_base_url": adapter.fhir_base,
        "token_url": adapter.token_url,
        "redirect_uri": adapter.redirect_uri,
        "key_id": adapter.key_id,
    }


@router.get("/epic/jwks.json")
def epic_jwks():
    return EpicFHIRAdapter.get_jwks()


@router.get("/epic/oauth/authorize")
def epic_oauth_authorize():
    adapter = EpicFHIRAdapter()
    if not adapter.is_configured:
        raise HTTPException(400, "EPIC_CLIENT_ID is not configured in backend/.env")
    return {"authorize_url": adapter.build_smart_authorize_url()}


@router.get("/epic/oauth/callback")
def epic_oauth_callback(
    code: str,
    state: str | None = None,
    db: Session = Depends(get_db),
):
    adapter = EpicFHIRAdapter()
    try:
        adapter.exchange_smart_code(code=code, state=state)
        sync_service.sync_all(db, use_mock_only=False, ehr_source="epic")
        return RedirectResponse(url="http://192.168.1.191:3005/patients?epic_connected=1")
    except Exception as exc:
        raise HTTPException(400, f"Epic OAuth callback failed: {exc}")


@router.get("/sources")
def list_sources():
    epic_live = EpicFHIRAdapter().is_live
    return {
        "sources": [
            {
                "id": "epic",
                "label": "Epic FHIR R4 (Live Sandbox)" if epic_live else "Epic FHIR R4 (Needs EPIC_CLIENT_ID)",
                "live": epic_live,
                "note": "Live Epic on FHIR R4 Sandbox" if epic_live else "Configure EPIC_CLIENT_ID in backend/.env",
            },
            {
                "id": "oracle",
                "label": "Oracle Health (Sandbox)",
                "live": False,
                "note": "Synthetic Oracle/Cerner FHIR — no Oracle credentials",
            },
        ],
        "disclaimer": "Live Epic on FHIR R4 EHR integration active.",
    }


@router.get("/{source}/metadata")
def metadata(source: str):
    if source not in VALID_SOURCES:
        return {"error": f"Unknown source. Use {VALID_SOURCES}", "disclaimer": _DISCLAIMER}
    return get_ehr_adapter(source).get_capability_statement()


@router.get("/{source}/patients")
def patients(source: str):
    return get_ehr_adapter(source).search_patients()


@router.get("/{source}/encounters")
def encounters(source: str):
    return get_ehr_adapter(source).search_encounters()


@router.get("/{source}/coverage")
def coverage(source: str):
    return get_ehr_adapter(source).search_coverage()


@router.post("/{source}/sync/all")
def sync_all(
    source: str,
    mock_only: bool | None = Query(None),
    db: Session = Depends(get_db),
):
    """Pull patient + encounter + insurance from EHR (HAPI / Epic / Oracle) into PostgreSQL."""
    if source not in VALID_SOURCES:
        return {"error": f"Unknown source. Use {VALID_SOURCES}", "disclaimer": _DISCLAIMER}
    epic_live = source == "epic" and EpicFHIRAdapter().is_live
    is_mock = (
        False
        if ((source == "hapi" or epic_live) and mock_only is not True)
        else (mock_only if mock_only is not None else True)
    )
    # Also ensure Availity payer ID mappings exist after coverage sync
    try:
        result = sync_service.sync_all(db, use_mock_only=is_mock, ehr_source=source)
    except RuntimeError as exc:
        raise HTTPException(400, str(exc))
    result["availity_mappings"] = sync_service.ensure_availity_payer_mappings(db)
    result["disclaimer"] = _DISCLAIMER
    return result

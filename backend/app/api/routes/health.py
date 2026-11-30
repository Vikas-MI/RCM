from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    db_ok = False
    db_error: str | None = None
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:  # noqa: BLE001
        db_error = str(exc.__class__.__name__)

    return {
        "status": "ok" if db_ok else "degraded",
        "app": settings.app_name,
        "env": settings.app_env,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "database": {
            "connected": db_ok,
            "error": db_error,
        },
        "note": (
            "RCM POC — Mock Epic/Oracle EHR + PostgreSQL + Mock Availity. "
            "Not live insurance verification."
        ),
    }


@router.get("/integrations/status")
def integrations_status(settings: Settings = Depends(get_settings)) -> dict:
    return {
        "ehr": {
            "epic": {
                "mode": "MOCK",
                "live": False,
                "note": "Mock Epic FHIR adapter — no Epic credentials",
            },
            "oracle_health": {
                "mode": "MOCK",
                "live": False,
                "note": "Mock Oracle Health FHIR adapter — no Oracle credentials",
            },
            "hapi_fhir": {
                "mode": "LIVE_PUBLIC",
                "base_url": settings.hapi_fhir_base_url,
                "live": True,
                "note": "Live public HAPI FHIR server (Patients, Encounters, Coverage, Claims, Documents, CoverageEligibilityResponse, PlanDefinition)",
            },
        },
        "availity": {
            "mode": "MOCK",
            "live": False,
            "enabled": False,
            "active_provider": "MOCK_AVAILITY",
            "note": "Availity payer directory + 270/271-style eligibility clearinghouse simulation.",
        },
        "eligibility_provider": {
            "active": "MOCK_AVAILITY",
            "live_fhir": True,
            "status": "ready",
            "note": "Live HAPI FHIR CoverageEligibilityResponse + Availity clearinghouse verification.",
        },
        "document_intelligence": {
            "active": "MOCK_AZURE_DI",
            "azure_configured": False,
            "note": "Optional learning module — not part of core Availity POC.",
        },
        "disclaimer": (
            "All external systems are simulated for this POC. Results are mock, not live."
        ),
    }

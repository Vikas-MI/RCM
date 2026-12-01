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
    from app.integrations.ehr.epic_adapter import EpicFHIRAdapter

    epic_adapter = EpicFHIRAdapter()
    epic_live = epic_adapter.is_live
    availity_live = bool(
        (settings.availity_client_id or "").strip()
        and (settings.availity_client_secret or "").strip()
    )
    return {
        "ehr": {
            "epic": {
                "mode": "EPIC_FHIR_LIVE" if epic_live else ("CONFIGURED" if epic_adapter.is_configured else "MOCK"),
                "live": epic_live,
                "configured": epic_adapter.is_configured,
                "base_url": settings.epic_fhir_base_url if epic_adapter.is_configured else None,
                "note": (
                    "Live Epic on FHIR R4 Sandbox connected."
                    if epic_live
                    else "Ready for EPIC_CLIENT_ID in backend/.env"
                ),
            },
            "oracle_health": {
                "mode": "MOCK",
                "live": False,
                "note": "Mock Oracle Health FHIR adapter — no Oracle credentials",
            },
        },
        "availity": {
            "mode": "AVAILITY_LIVE_API" if availity_live else "MOCK",
            "live": availity_live,
            "enabled": availity_live,
            "active_provider": "AVAILITY_LIVE_API" if availity_live else "MOCK_AVAILITY",
            "base_url": settings.availity_base_url if availity_live else None,
            "note": (
                "Live Availity Developer Portal OAuth2 + Coverages API connected."
                if availity_live
                else "Availity payer directory + 270/271-style eligibility clearinghouse simulation."
            ),
        },
        "eligibility_provider": {
            "active": "AVAILITY_LIVE_API" if availity_live else "MOCK_AVAILITY",
            "live_availity": availity_live,
            "status": "ready",
            "note": "Live Availity Coverages API v1 real-time eligibility verification.",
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

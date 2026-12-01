"""Live Epic on FHIR R4 adapter supporting Backend Systems (RS384 JWT) & SMART OAuth2.

Falls back to deterministic mock responses only when EPIC_CLIENT_ID is not set.
"""

from __future__ import annotations

import json
import secrets
import time
import uuid
from copy import deepcopy
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import get_settings
from app.integrations.ehr import mock_fhir_data as mock
from app.integrations.ehr.base import EHRAdapter

_BACKEND_ROOT = Path(__file__).resolve().parents[3]

# Official Epic on FHIR R4 Sandbox test patients
_EPIC_SANDBOX_PATIENT_IDS = [
    "erXuFYUfucBZaryVksYEcMg3",  # Camila Maria Lopez
    "eq081-VQEgP8drUUqCWzHfw3",  # Derrick Lin
    "e63wRTbPfr1p8UW81d8Seiw3",  # Theodore Mychart
]

_DISCLAIMER = (
    "MOCK EPIC – Simulated Epic FHIR R4 responses (no EPIC_CLIENT_ID configured)."
)


class EpicFHIRAdapter(EHRAdapter):
    """Connects to live Epic FHIR R4 when configured, or falls back to mock."""

    _cached_token: str | None = None
    _token_expires_at: float = 0.0
    _smart_token: str | None = None
    _smart_patient_id: str | None = None
    _smart_expires_at: float = 0.0
    _pending_states: dict[str, float] = {}

    def __init__(self, use_mock: bool | None = None):
        self.settings = get_settings()
        self.client_id = (self.settings.epic_client_id or "").strip()
        self.client_secret = (self.settings.epic_client_secret or "").strip()
        self.fhir_base = self.settings.epic_fhir_base_url.rstrip("/")
        self.token_url = self.settings.epic_token_url.strip()
        self.authorize_url = self.settings.epic_authorize_url.strip()
        self.redirect_uri = self.settings.epic_redirect_uri.strip()
        self.key_id = self.settings.epic_key_id.strip()
        self.jku_url = (self.settings.epic_jku_url or "").strip()

        key_path = Path(self.settings.epic_private_key_path)
        if not key_path.is_absolute():
            key_path = _BACKEND_ROOT / key_path
        self.private_key_path = key_path

        if use_mock is not None:
            self.use_mock = use_mock
        else:
            self.use_mock = not self.is_configured

    @property
    def is_configured(self) -> bool:
        return bool(self.client_id)

    @property
    def has_private_key(self) -> bool:
        return self.private_key_path.exists()

    @property
    def has_smart_session(self) -> bool:
        return bool(
            EpicFHIRAdapter._smart_token
            and time.time() < EpicFHIRAdapter._smart_expires_at - 15
        )

    @property
    def is_live(self) -> bool:
        return bool(
            not self.use_mock
            and self.is_configured
            and (self.has_private_key or self.has_smart_session)
        )

    @classmethod
    def get_jwks(cls) -> dict[str, Any]:
        jwks_path = _BACKEND_ROOT / "keys" / "epic_jwks.json"
        if jwks_path.exists():
            return json.loads(jwks_path.read_text(encoding="utf-8"))
        return {"keys": []}

    @classmethod
    def get_public_cert_pem(cls) -> str:
        cert_path = _BACKEND_ROOT / "keys" / "epic_public_cert.pem"
        if cert_path.exists():
            return cert_path.read_text(encoding="utf-8")
        return ""

    def build_smart_authorize_url(self) -> str:
        if not self.client_id:
            raise RuntimeError("EPIC_CLIENT_ID is not set in backend/.env")
        state = secrets.token_urlsafe(16)
        EpicFHIRAdapter._pending_states[state] = time.time() + 600
        params = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "scope": "openid fhirUser launch/patient patient/Patient.read patient/Encounter.read patient/Coverage.read",
            "state": state,
            "aud": self.fhir_base,
        }
        return f"{self.authorize_url}?{urlencode(params)}"

    def exchange_smart_code(self, code: str, state: str | None = None) -> dict[str, Any]:
        if state and state in EpicFHIRAdapter._pending_states:
            EpicFHIRAdapter._pending_states.pop(state, None)

        data: dict[str, str] = {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": self.redirect_uri,
            "client_id": self.client_id,
        }
        if self.client_secret:
            data["client_secret"] = self.client_secret
        elif self.has_private_key:
            data["client_assertion_type"] = (
                "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
            )
            data["client_assertion"] = self._sign_client_assertion()

        with httpx.Client(timeout=20.0) as client:
            resp = client.post(self.token_url, data=data)
            resp.raise_for_status()
            tok = resp.json()

        EpicFHIRAdapter._smart_token = tok["access_token"]
        EpicFHIRAdapter._smart_patient_id = tok.get("patient")
        EpicFHIRAdapter._smart_expires_at = time.time() + float(
            tok.get("expires_in", 300)
        )
        return {
            "connected": True,
            "patient": EpicFHIRAdapter._smart_patient_id,
            "scope": tok.get("scope"),
            "expires_in": tok.get("expires_in"),
        }

    def _sign_client_assertion(self) -> str:
        private_pem = self.private_key_path.read_bytes()
        now = int(time.time())
        claims = {
            "iss": self.client_id,
            "sub": self.client_id,
            "aud": self.token_url,
            "jti": str(uuid.uuid4()),
            "iat": now,
            "nbf": now - 5,
            "exp": now + 240,  # Epic requires <= 5 minutes
        }
        headers: dict[str, Any] = {"typ": "JWT", "kid": self.key_id}
        if self.jku_url:
            headers["jku"] = self.jku_url
        return jwt.encode(
            claims,
            private_pem,
            algorithm="RS384",
            headers=headers,
        )

    def _get_access_token(self) -> str:
        if self.has_smart_session and EpicFHIRAdapter._smart_token:
            return EpicFHIRAdapter._smart_token

        now = time.time()
        if (
            EpicFHIRAdapter._cached_token
            and now < EpicFHIRAdapter._token_expires_at - 20
        ):
            return EpicFHIRAdapter._cached_token

        if not self.client_id:
            raise RuntimeError("EPIC_CLIENT_ID is not configured in .env")
        if not self.has_private_key:
            raise RuntimeError(
                f"Epic private key not found at {self.private_key_path}"
            )

        assertion = self._sign_client_assertion()
        with httpx.Client(timeout=20.0) as client:
            resp = client.post(
                self.token_url,
                data={
                    "grant_type": "client_credentials",
                    "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
                    "client_assertion": assertion,
                },
            )
            if resp.status_code != 200:
                raise RuntimeError(
                    f"Epic OAuth2 token failed ({resp.status_code}): {resp.text[:300]}"
                )
            tok = resp.json()

        token = tok["access_token"]
        EpicFHIRAdapter._cached_token = token
        EpicFHIRAdapter._token_expires_at = now + float(tok.get("expires_in", 300))
        return token

    def _fhir_get(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        token = self._get_access_token()
        with httpx.Client(timeout=20.0) as client:
            resp = client.get(
                f"{self.fhir_base}/{path.lstrip('/')}",
                params=params or {},
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/fhir+json",
                },
            )
            resp.raise_for_status()
            return resp.json()

    def get_capability_statement(self) -> dict[str, Any]:
        if not self.use_mock:
            try:
                with httpx.Client(timeout=15.0) as client:
                    resp = client.get(
                        f"{self.fhir_base}/metadata",
                        headers={"Accept": "application/fhir+json"},
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        data["source"] = "EPIC_FHIR"
                        return data
            except Exception:
                pass
        cap = deepcopy(mock.MOCK_CAPABILITY)
        cap["software"] = {"name": "Mock Epic FHIR", "version": "poc-mock"}
        cap["source"] = "MOCK_EPIC"
        cap["message"] = _DISCLAIMER
        return cap

    def search_patients(self, **params: Any) -> dict[str, Any]:
        if not self.is_live:
            return self._tag_bundle(deepcopy(mock.MOCK_PATIENT_BUNDLE), "Patient")

        # Validate OAuth2 access token before querying Epic FHIR R4
        self._get_access_token()

        entries: list[dict[str, Any]] = []
        seen_ids: set[str] = set()

        # If SMART login returned a specific patient context, fetch them first
        if EpicFHIRAdapter._smart_patient_id:
            try:
                pat = self.get_patient(EpicFHIRAdapter._smart_patient_id)
                if pat.get("resourceType") == "Patient" and pat.get("id"):
                    entries.append({"resource": pat})
                    seen_ids.add(str(pat["id"]))
            except Exception:
                pass

        # Fetch official Epic sandbox test patients directly by ID
        for pid in _EPIC_SANDBOX_PATIENT_IDS:
            if pid in seen_ids:
                continue
            try:
                pat = self.get_patient(pid)
                if pat.get("resourceType") == "Patient" and pat.get("id"):
                    entries.append({"resource": pat})
                    seen_ids.add(str(pat["id"]))
            except Exception:
                continue

        # Also try searching by family name if caller passed params
        if params:
            try:
                bundle = self._fhir_get("Patient", params=params)
                for e in bundle.get("entry", []):
                    res = e.get("resource") or {}
                    rid = str(res.get("id") or "")
                    if res.get("resourceType") == "Patient" and rid and rid not in seen_ids:
                        entries.append({"resource": res})
                        seen_ids.add(rid)
            except Exception:
                pass

        if not entries:
            return {
                "resourceType": "Bundle",
                "type": "searchset",
                "total": 0,
                "entry": [],
                "source": "EPIC_FHIR",
            }

        return {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "entry": entries,
            "source": "EPIC_FHIR",
        }

    def get_patient(self, external_id: str) -> dict[str, Any]:
        if self.is_live:
            return self._fhir_get(f"Patient/{external_id}")

        for entry in mock.MOCK_PATIENT_BUNDLE.get("entry", []):
            res = entry.get("resource") or {}
            if res.get("id") == external_id or res.get("id") == external_id.replace(
                "epic-", ""
            ):
                return self._tag_resource(deepcopy(res), "Patient")
        return {
            "resourceType": "OperationOutcome",
            "issue": [
                {
                    "severity": "error",
                    "diagnostics": f"Mock Epic patient {external_id} not found",
                }
            ],
            "source": "MOCK_EPIC",
            "message": _DISCLAIMER,
        }

    def search_encounters(self, **params: Any) -> dict[str, Any]:
        if not self.is_live:
            return self._tag_bundle(deepcopy(mock.MOCK_ENCOUNTER_BUNDLE), "Encounter")

        patient_ids = (
            [params["patient"]]
            if params.get("patient")
            else (
                [EpicFHIRAdapter._smart_patient_id]
                if EpicFHIRAdapter._smart_patient_id
                else _EPIC_SANDBOX_PATIENT_IDS
            )
        )
        entries: list[dict[str, Any]] = []
        seen: set[str] = set()
        for pid in patient_ids:
            if not pid:
                continue
            try:
                bundle = self._fhir_get("Encounter", params={"patient": pid})
                for e in bundle.get("entry", []):
                    res = e.get("resource") or {}
                    rid = str(res.get("id") or "")
                    if res.get("resourceType") == "Encounter" and rid and rid not in seen:
                        entries.append({"resource": res})
                        seen.add(rid)
            except Exception:
                continue

        return {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "entry": entries,
            "source": "EPIC_FHIR",
        }

    def search_coverage(self, **params: Any) -> dict[str, Any]:
        if not self.is_live:
            return self._tag_bundle(deepcopy(mock.MOCK_COVERAGE_BUNDLE), "Coverage")

        patient_ids = (
            [params["patient"]]
            if params.get("patient")
            else (
                [EpicFHIRAdapter._smart_patient_id]
                if EpicFHIRAdapter._smart_patient_id
                else _EPIC_SANDBOX_PATIENT_IDS
            )
        )
        entries: list[dict[str, Any]] = []
        seen: set[str] = set()
        for pid in patient_ids:
            if not pid:
                continue
            try:
                bundle = self._fhir_get("Coverage", params={"patient": pid})
                for e in bundle.get("entry", []):
                    res = e.get("resource") or {}
                    rid = str(res.get("id") or "")
                    if res.get("resourceType") == "Coverage" and rid and rid not in seen:
                        entries.append({"resource": res})
                        seen.add(rid)
            except Exception:
                continue

        return {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "entry": entries,
            "source": "EPIC_FHIR",
        }

    def _tag_bundle(self, bundle: dict[str, Any], rtype: str) -> dict[str, Any]:
        bundle["source"] = "MOCK_EPIC"
        bundle["message"] = _DISCLAIMER
        for entry in bundle.get("entry", []):
            res = entry.get("resource") or {}
            if res.get("resourceType") == rtype:
                entry["resource"] = self._tag_resource(res, rtype)
            if rtype in ("Encounter", "Coverage"):
                self._rewrite_patient_ref(entry.get("resource") or {})
        return bundle

    def _tag_resource(self, res: dict[str, Any], rtype: str) -> dict[str, Any]:
        rid = res.get("id") or "unknown"
        if not str(rid).startswith("epic-"):
            res["id"] = f"epic-{rid}"
        res["meta"] = {
            **(res.get("meta") or {}),
            "source": "MOCK_EPIC",
            "tag": [{"system": "https://smart-rcm.local/mock", "code": "MOCK_EPIC"}],
        }
        res["extension"] = (res.get("extension") or []) + [
            {
                "url": "https://smart-rcm.local/ehr-system",
                "valueString": "MOCK_EPIC",
            }
        ]
        if rtype == "Patient":
            res["identifier"] = (res.get("identifier") or []) + [
                {
                    "system": "urn:oid:mock.epic.patient",
                    "value": res["id"],
                    "type": {"text": "Mock Epic Patient ID"},
                }
            ]
        return res

    def _rewrite_patient_ref(self, res: dict[str, Any]) -> None:
        for key in ("subject", "beneficiary", "patient"):
            ref_obj = res.get(key)
            if isinstance(ref_obj, dict) and "reference" in ref_obj:
                ref = ref_obj["reference"]
                if ref.startswith("Patient/") and not ref.startswith("Patient/epic-"):
                    ref_obj["reference"] = ref.replace("Patient/", "Patient/epic-", 1)

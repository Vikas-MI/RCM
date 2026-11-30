from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.documents.mock_azure_di import (
    AzureDocumentIntelligenceStub,
    MockAzureDocumentIntelligence,
)
from app.models.document import HealthcareDocument


def list_documents(db: Session, patient_id: UUID | None = None) -> list[HealthcareDocument]:
    stmt = select(HealthcareDocument).order_by(HealthcareDocument.created_at.desc())
    if patient_id:
        stmt = stmt.where(HealthcareDocument.patient_id == patient_id)
    return list(db.scalars(stmt).all())


def extract_document(
    db: Session,
    *,
    filename: str,
    doc_type: str,
    patient_id: UUID | None = None,
    use_azure: bool = False,
    hint: dict | None = None,
) -> HealthcareDocument:
    provider = (
        AzureDocumentIntelligenceStub() if use_azure else MockAzureDocumentIntelligence()
    )
    result = provider.extract(doc_type=doc_type, filename=filename, hint=hint)
    doc = HealthcareDocument(
        patient_id=patient_id,
        filename=filename,
        doc_type=doc_type,
        source="MOCK",
        ocr_provider=result.get("provider", "MOCK_AZURE_DI"),
        ocr_status="extracted" if result.get("fields") else "failed",
        extracted_fields=result.get("fields"),
        raw_ocr=result,
        notes=result.get("message"),
        extracted_at=datetime.now(timezone.utc),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc


def sync_documents_from_hapi(db: Session, limit: int = 15) -> dict:
    """Sync live DocumentReference resources directly from https://hapi.fhir.org/baseR4."""
    import base64
    from app.integrations.ehr.hapi_adapter import HAPIFHIRAdapter
    from app.models.patient import Patient

    adapter = HAPIFHIRAdapter()
    patients = list(db.scalars(select(Patient)).all())

    try:
        bundle = adapter.search_documents(_count=limit)
        entries = bundle.get("entry", [])
    except Exception as exc:
        return {"created": 0, "error": f"Failed to fetch live documents from HAPI FHIR: {exc}"}

    created = 0
    updated = 0

    for idx, entry in enumerate(entries):
        res = entry.get("resource", {})
        doc_id = str(res.get("id") or f"doc-{idx}")
        filename = f"FHIR-DOC-{doc_id}.txt"

        existing = db.scalar(
            select(HealthcareDocument).where(HealthcareDocument.filename == filename)
        )
        if existing:
            updated += 1
            continue

        content_item = res.get("content", [{}])[0].get("attachment", {})
        title = (
            content_item.get("title")
            or res.get("type", {}).get("text")
            or f"Clinical Note {doc_id}"
        )
        mime_type = content_item.get("contentType") or "text/plain"
        b64_data = content_item.get("data")
        decoded_snippet = ""
        if b64_data:
            try:
                decoded_snippet = base64.b64decode(b64_data).decode("utf-8", errors="ignore")[:300]
            except Exception:
                decoded_snippet = "[Binary Attachment]"

        pat_ref = res.get("subject", {}).get("reference", "")
        pat_id_str = pat_ref.replace("Patient/", "").strip() if pat_ref else ""
        matched_pat = next((p for p in patients if p.external_ehr_patient_id == pat_id_str), None)
        if not matched_pat and patients:
            matched_pat = patients[idx % len(patients)]

        loinc = ""
        for coding in res.get("type", {}).get("coding", []):
            if coding.get("code"):
                loinc = coding.get("code")
                break

        doc_type = "medical_record"
        if "eob" in title.lower() or "benefit" in title.lower():
            doc_type = "eob"
        elif "card" in title.lower() or "insurance" in title.lower():
            doc_type = "insurance_card"
        elif "claim" in title.lower() or "1500" in title.lower():
            doc_type = "cms1500"

        doc = HealthcareDocument(
            patient_id=matched_pat.id if matched_pat else None,
            filename=filename,
            doc_type=doc_type,
            mime_type=mime_type,
            source="HAPI_FHIR",
            ocr_provider="HAPI_FHIR_DOCUMENT_REFERENCE",
            ocr_status="extracted",
            extracted_fields={
                "title": title,
                "loinc_code": loinc or "34109-9",
                "fhir_document_id": doc_id,
                "preview": decoded_snippet or "Live HL7 FHIR clinical record note",
            },
            raw_ocr={"resource": res},
            notes=f"Live DocumentReference {doc_id} synced from https://hapi.fhir.org/baseR4",
            extracted_at=datetime.now(timezone.utc),
        )
        db.add(doc)
        created += 1

    db.commit()
    return {
        "created_documents": created,
        "updated_documents": updated,
        "source": "HAPI_FHIR",
    }

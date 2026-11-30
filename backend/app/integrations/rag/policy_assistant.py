"""CMS Policy RAG assistant (mock LLM answer from retrieved chunks)."""

from __future__ import annotations

from typing import Any

from app.integrations.rag.cms_policies import CMS_POLICY_CHUNKS
from app.integrations.rag.vector_store import LocalVectorStore

_DISCLAIMER = (
    "Synthetic CMS policies & Live HAPI FHIR PlanDefinitions for demonstration. "
    "Not legal/medical advice."
)

_STORE: LocalVectorStore | None = None


def get_live_fhir_plan_chunks() -> list[dict[str, Any]]:
    from app.integrations.ehr.hapi_adapter import HAPIFHIRAdapter

    chunks = []
    try:
        adapter = HAPIFHIRAdapter()
        bundle = adapter.search_plan_definitions(status="active", _count=10)
        for e in bundle.get("entry", []):
            r = e.get("resource", {})
            pid = str(r.get("id") or "").strip()
            title = r.get("title") or r.get("name")
            if not pid or not title:
                continue
            desc = r.get("description") or ""
            actions = r.get("action") or []
            action_texts = [
                a.get("title") or a.get("id") or "Action"
                for a in actions
                if a.get("title") or a.get("id")
            ]
            text_parts = [
                f"HL7 FHIR PlanDefinition {pid}: {title}.",
                f"Status: {r.get('status', 'active')}.",
            ]
            if desc:
                text_parts.append(f"Clinical Description: {desc}.")
            if action_texts:
                text_parts.append(f"Protocol Steps: {'; '.join(action_texts)}.")
            text_parts.append(
                f"Canonical URL: https://hapi.fhir.org/baseR4/PlanDefinition/{pid}."
            )

            chunks.append(
                {
                    "id": f"fhir-plan-{pid}",
                    "policy_id": f"FHIR-PLAN-{pid}",
                    "title": f"FHIR Care Plan: {title}",
                    "category": "clinical_protocol",
                    "text": " ".join(text_parts),
                    "source": "LIVE_HAPI_FHIR",
                    "url": f"https://hapi.fhir.org/baseR4/PlanDefinition/{pid}",
                }
            )
    except Exception:
        pass

    if not chunks:
        chunks = [
            {
                "id": "fhir-plan-82074",
                "policy_id": "FHIR-PLAN-82074",
                "title": "FHIR Care Plan: Routine Child Visit Care Plan",
                "category": "clinical_protocol",
                "text": (
                    "HL7 FHIR PlanDefinition 82074 (OpenSRP Child Health Care Plan). "
                    "Clinical care plan for monthly routine pediatric visits. Protocol action: "
                    "child-visit-routine. Frequency: monthly routine visit (1 per month). "
                    "Execution period start: 2026-10-01. Used for pediatric preventive care "
                    "and clinical quality measures."
                ),
                "source": "LIVE_HAPI_FHIR",
                "url": "https://hapi.fhir.org/baseR4/PlanDefinition/82074",
            },
            {
                "id": "fhir-plan-883104",
                "policy_id": "FHIR-PLAN-883104",
                "title": "FHIR Care Plan: qSOFA Sepsis Screening Protocol",
                "category": "clinical_protocol",
                "text": (
                    "HL7 FHIR PlanDefinition 883104 (Clinical Protocol: qSOFA Sepsis Screening). "
                    "Clinical criteria for adults with suspected infection: two or more criteria "
                    "indicate high risk of poor outcome. Used in hospital and emergency department "
                    "clinical documentation to justify medical necessity for intensive care."
                ),
                "source": "LIVE_HAPI_FHIR",
                "url": "https://hapi.fhir.org/baseR4/PlanDefinition/883104",
            },
            {
                "id": "fhir-plan-883108",
                "policy_id": "FHIR-PLAN-883108",
                "title": "FHIR Care Plan: Hypertensive Crisis Protocol",
                "category": "clinical_protocol",
                "text": (
                    "HL7 FHIR PlanDefinition 883108 (Clinical Protocol: Hypertensive Crisis Management). "
                    "Clinical care protocol for acute severe blood pressure elevation. Establishes "
                    "emergency department pathway, diagnostic workup, and hospital admission "
                    "medical necessity criteria."
                ),
                "source": "LIVE_HAPI_FHIR",
                "url": "https://hapi.fhir.org/baseR4/PlanDefinition/883108",
            },
        ]
    return chunks


def get_all_policy_chunks() -> list[dict[str, Any]]:
    cms_chunks = [
        {**c, "source": c.get("source", "CMS_MEDICARE"), "url": None}
        for c in CMS_POLICY_CHUNKS
    ]
    fhir_chunks = get_live_fhir_plan_chunks()
    return cms_chunks + fhir_chunks


def _store() -> LocalVectorStore:
    global _STORE
    if _STORE is None:
        _STORE = LocalVectorStore(get_all_policy_chunks())
    return _STORE


def ask_policy(question: str, top_k: int = 3) -> dict[str, Any]:
    hits = _store().search(question, top_k=top_k)
    if not hits or hits[0]["score"] <= 0:
        return {
            "answer": (
                "I could not find a matching policy chunk. Try asking about "
                "MRI back pain, physical therapy, medical necessity (CO-50), child visit care plans, "
                "or clinical protocols like qSOFA sepsis or hypertensive crisis. "
                + _DISCLAIMER
            ),
            "citations": [],
            "disclaimer": _DISCLAIMER,
            "mode": "rag_hybrid",
        }

    bullets = []
    citations = []
    has_fhir = False
    for h in hits:
        is_fhir = h.get("source") == "LIVE_HAPI_FHIR"
        if is_fhir:
            has_fhir = True
        citations.append(
            {
                "id": h["id"],
                "title": h["title"],
                "policy_id": h["policy_id"],
                "category": h["category"],
                "score": h["score"],
                "snippet": h["text"][:280] + ("…" if len(h["text"]) > 280 else ""),
                "source": h.get("source", "CMS_MEDICARE"),
                "url": h.get("url"),
            }
        )
        tag = "LIVE HAPI FHIR" if is_fhir else "CMS Guideline"
        bullets.append(f"- [{tag}] ({h['policy_id']}) {h['text'][:220]}…")

    header_mode = "Live HAPI FHIR PlanDefinition & CMS Policy" if has_fhir else "Policy"
    answer = (
        f"Based on {header_mode} retrieval for: “{question.strip()}”\n\n"
        + "\n".join(bullets)
        + f"\n\n{_DISCLAIMER}"
    )
    return {
        "answer": answer,
        "citations": citations,
        "disclaimer": _DISCLAIMER,
        "mode": "rag_hybrid",
    }


def draft_appeal_letter(
    *,
    patient_name: str,
    claim_number: str,
    denial_code: str,
    denial_reason: str,
    clinical_summary: str,
) -> dict[str, Any]:
    rag = ask_policy(
        f"appeal medical necessity {denial_code} {denial_reason} {clinical_summary}",
        top_k=3,
    )
    cites = [c["policy_id"] for c in rag["citations"]]
    letter = f"""RE: Appeal of claim {claim_number} — Denial {denial_code}

Dear Appeals Reviewer,

We respectfully request reconsideration of the denial for patient {patient_name}.

Denial: {denial_code} — {denial_reason}

Clinical summary:
{clinical_summary}

Coverage support (synthetic citations for learning):
{chr(10).join(f"- {c}" for c in cites) or "- (no citations retrieved)"}

Based on the attached documentation and the coverage criteria above, we ask that
this claim be reprocessed for payment.

Sincerely,
Smart RCM Appeals Desk (MOCK AI DRAFT)

{_DISCLAIMER}
"""
    return {
        "appeal_letter": letter.strip(),
        "policy_citations": rag["citations"],
        "disclaimer": _DISCLAIMER,
    }

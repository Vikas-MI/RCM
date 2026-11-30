from fastapi import APIRouter

from app.integrations.rag.policy_assistant import ask_policy, get_all_policy_chunks
from app.schemas.policy import PolicyAskIn, PolicyAskOut

router = APIRouter(prefix="/policy", tags=["policy-rag"])


@router.get("/corpus")
def corpus():
    """List CMS policy chunks and live HAPI FHIR PlanDefinitions in the local vector store."""
    chunks = get_all_policy_chunks()
    return {
        "chunks": [
            {
                "id": c["id"],
                "title": c["title"],
                "policy_id": c["policy_id"],
                "category": c["category"],
                "source": c.get("source", "CMS_MEDICARE"),
                "url": c.get("url"),
            }
            for c in chunks
        ],
        "eli5": (
            "Knowledge corpus combining CMS Medicare guidelines and live HL7 FHIR "
            "PlanDefinitions fetched from HAPI FHIR (https://hapi.fhir.org/baseR4)."
        ),
        "disclaimer": "CMS Guidelines & Live HAPI FHIR PlanDefinitions for clinical decision support.",
    }


@router.post("/ask", response_model=PolicyAskOut)
def ask(body: PolicyAskIn):
    return ask_policy(body.question, top_k=body.top_k)

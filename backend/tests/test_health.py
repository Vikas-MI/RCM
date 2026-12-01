from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_integrations_status_shape() -> None:
    response = client.get("/api/integrations/status")
    assert response.status_code == 200
    body = response.json()
    if body["availity"]["enabled"]:
        assert body["availity"]["mode"] == "AVAILITY_LIVE_API"
        assert "AVAILITY_LIVE_API" in body["eligibility_provider"]["active"]
    else:
        assert body["availity"]["enabled"] is False
        assert body["eligibility_provider"]["active"] in {"mock", "MOCK_AVAILITY"}
    if body["ehr"]["epic"]["configured"]:
        assert "fhir.epic.com" in body["ehr"]["epic"]["base_url"]
    else:
        assert body["ehr"]["epic"]["mode"] == "MOCK"


def test_health_endpoint_shape() -> None:
    """Health should always return JSON; DB may be degraded if Postgres is down."""
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] in {"ok", "degraded"}
    assert "database" in body
    assert "connected" in body["database"]
    assert body["app"]

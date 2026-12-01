from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment / .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Smart RCM Eligibility"
    app_env: str = "development"
    log_level: str = "INFO"

    database_url: str = (
        "postgresql+psycopg://postgres:password@localhost:5432/smart_rcm_eligibility"
    )

    availity_client_id: str | None = None
    availity_client_secret: str | None = None
    availity_base_url: str = "https://api.availity.com/availity/v1"
    epic_client_id: str | None = None
    epic_client_secret: str | None = None
    epic_fhir_base_url: str = "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4"
    epic_token_url: str = "https://fhir.epic.com/interconnect-fhir-oauth/oauth2/token"
    epic_authorize_url: str = "https://fhir.epic.com/interconnect-fhir-oauth/oauth2/authorize"
    epic_private_key_path: str = "keys/epic_private.pem"
    epic_key_id: str = "epic-sandbox-rsa-1"
    epic_jku_url: str | None = None
    epic_redirect_uri: str = "http://192.168.1.191:8080/api/ehr/epic/oauth/callback"
    cors_origins: str = (
        "http://192.168.1.191:3005,http://localhost:3005,http://localhost:3000,http://192.168.1.191:3000"
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Repo-root .env, relative to apps/server (where you run uv). Missing file is fine (Docker uses env vars).
    model_config = SettingsConfigDict(env_file="../../.env", extra="ignore")

    database_url: str = "postgresql+asyncpg://derham:derham@localhost:5432/derham"
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: list[str] = ["http://localhost:3000", "http://localhost:3001"]

    session_cookie: str = "derham_session"
    session_ttl_seconds: int = 7 * 24 * 3600
    cookie_secure: bool = False  # set true behind HTTPS

    s3_endpoint_url: str = "http://localhost:9000"
    s3_access_key: str = "derham"
    s3_secret_key: str = "derham-dev-secret"
    s3_bucket: str = "derham-files"

    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""

    # Embeddings for the Algerian law corpus (OpenAI-compatible /embeddings). The vector size must match
    # legal_articles.embedding in sql/schema/60_legal.sql.
    embed_base_url: str = ""
    embed_api_key: str = ""
    embed_model: str = ""
    embed_dim: int = 1024


settings = Settings()

from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Repo-root .env, relative to apps/server (where you run uv). Missing file is fine (Docker uses env vars).
    model_config = SettingsConfigDict(env_file="../../.env", extra="ignore")

    database_url: str = "postgresql+asyncpg://derham:derham@localhost:5432/derham"
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: list[str] = [
        "http://localhost:3000",
        "http://localhost:3001",
        "https://localhost:3001",
        "https://localhost:3002",
    ]

    session_cookie: str = "derham_session"
    session_ttl_seconds: int = 7 * 24 * 3600
    cookie_secure: bool = False  # set true behind HTTPS
    # Rate limiting (core/ratelimit.py). TRUSTED_PROXY_HOPS: how many proxies in front append to X-Forwarded-For
    # (production: ngrok then nginx = 2); 0 trusts no header and takes the connection's address.
    rate_limit_enabled: bool = True
    trusted_proxy_hops: int = 0

    s3_endpoint_url: str = "http://localhost:9000"
    s3_access_key: str = "derham"
    s3_secret_key: str = "derham-dev-secret"
    s3_bucket: str = "derham-files"

    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    # A faster model for the many small calls of the compliance check (one per clause); the main model otherwise.
    llm_fast_model: str = ""
    # The longest reply asked for. Without it OpenRouter reserves the model's maximum (up to 131k tokens) against
    # the balance and refuses the request on a low one. The longest answers (chat with sources, policy drafts)
    # stay well under it.
    llm_max_tokens: int = 8192
    # How hard a reasoning model thinks on mechanical steps (splitting, routing, key facts): "low", "high", "max",
    # or "" to send nothing (models without the option). Legal verdicts always use the model's own default.
    llm_light_effort: str = "low"
    # Encryption at rest (core/crypto.py): "v1:<base64 32 bytes>,v2:..."; the newest seals, older ones still open.
    # Only in the environment: never in the database, git or backups. Losing every version loses the data.
    master_keys: str = ""
    # A legal verdict's answer budget (reasoning included): one that runs past it is asked again with light reasoning,
    # in seconds, rather than reasoning for a minute (LLM_MAX_TOKENS is the default for the rest).
    llm_check_max_tokens: int = 4096
    # The AI provider limits request rates: at most this many calls at once across the whole process (several
    # analyses share it), and a 429 or a temporary 5xx is retried this many times, waiting as the provider asks.
    llm_max_concurrency: int = 10
    llm_retries: int = 3

    # Embeddings for the Algerian law corpus (OpenAI-compatible /embeddings). The vector size must match
    # legal_articles.embedding in sql/schema/60_legal.sql.
    embed_base_url: str = ""
    embed_api_key: str = ""
    embed_model: str = ""
    embed_dim: int = 1024

    # Outgoing email (team invites). Off while smtp_host is empty: nothing is sent, and dev and tests need no
    # mail server. smtp_security: "ssl" (implicit TLS, usually port 465), "starttls" (port 587) or "none".
    smtp_host: str = ""
    smtp_port: int = 465
    smtp_security: Literal["ssl", "starttls", "none"] = "ssl"
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""  # the sender address; defaults to smtp_username
    smtp_from_name: str = "Derham"
    # The web app's address, for links in emails.
    app_url: str = "http://localhost:3000"

    @property
    def smtp_sender(self) -> str:
        return self.smtp_from or self.smtp_username


settings = Settings()

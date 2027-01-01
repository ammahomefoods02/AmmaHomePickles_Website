"""Small, deterministic security configuration helpers."""

PRODUCTION_ORIGINS = (
    "https://ammahomepickles.in",
    "https://www.ammahomepickles.in",
    "https://ammahomepickles-website.pages.dev",
    "https://app.ammahomepickles.in",
    "capacitor://localhost",
)
DEVELOPMENT_ORIGINS = (
    "http://localhost:5173",
    "https://localhost",
)


def build_cors_origins(frontend_url: str, is_production: bool) -> list[str]:
    """Return explicit browser origins; never include localhost in production."""
    origins = list(PRODUCTION_ORIGINS)
    configured = (frontend_url or "").strip().rstrip("/")
    if configured and (not is_production or not configured.startswith(("http://localhost", "https://localhost", "http://127.0.0.1", "https://127.0.0.1"))):
        origins.append(configured)
    if not is_production:
        origins.extend(DEVELOPMENT_ORIGINS)
    return list(dict.fromkeys(origins))

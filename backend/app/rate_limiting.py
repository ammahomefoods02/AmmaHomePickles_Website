def should_bypass_rate_limit(method: str) -> bool:
    """Return True for browser preflight requests handled by CORS middleware."""
    return str(method or "").upper() == "OPTIONS"

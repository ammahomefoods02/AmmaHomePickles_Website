def mobile_session_role(user: dict) -> str | None:
    """Return the permitted mobile role; admins must have completed 2FA setup."""
    if not isinstance(user, dict):
        return None
    role = str(user.get("role") or "customer").strip().lower()
    if role == "customer":
        return "customer"
    if role == "admin" and user.get("admin_2fa_enabled") is True:
        return "admin"
    return None


def mobile_session_is_valid(
    token_role: str,
    stored_session_role: str | None,
    user_role: str | None,
    admin_2fa_enabled: bool | None,
) -> bool:
    """Bind a bearer token to its stored role and current account security state."""
    expected = str(token_role or "").strip().lower()
    stored = str(stored_session_role or "").strip().lower()
    actual = str(user_role or "customer").strip().lower()
    if expected not in {"customer", "admin"} or stored != expected or actual != expected:
        return False
    if expected == "admin" and admin_2fa_enabled is not True:
        return False
    return True

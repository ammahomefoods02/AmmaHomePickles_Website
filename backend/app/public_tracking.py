from urllib.parse import urlsplit


def _safe_https_url(value):
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = urlsplit(value.strip())
        if parsed.scheme.lower() != "https" or not parsed.hostname or parsed.username or parsed.password:
            return None
        return value.strip()[:2048]
    except Exception:
        return None


def public_tracking_payload(order):
    """Build a deliberately minimal, non-personal public tracking response."""
    history = []
    for entry in (order.get("status_history") or [])[-30:]:
        if not isinstance(entry, dict):
            continue
        status = str(entry.get("status") or "").strip()[:64]
        at = entry.get("at")
        if status and at is not None:
            history.append({"status": status, "at": at})

    payload = {
        "order_number": str(order.get("order_number") or "")[:64],
        "status": str(order.get("status") or "")[:64],
        "awb": str(order.get("awb") or "")[:64],
        "awb_code": str(order.get("awb_code") or "")[:64],
        "courier": str(order.get("courier") or "")[:100],
        "courier_name": str(order.get("courier_name") or "")[:100],
        "tracking_url": _safe_https_url(order.get("tracking_url")),
        "shiprocket_status": str(order.get("shiprocket_status") or "")[:64],
        "created_at": order.get("created_at"),
        "updated_at": order.get("updated_at"),
        "status_history": history,
    }
    return {key: value for key, value in payload.items() if value not in (None, "")}

from datetime import datetime, timezone
from typing import Optional


def as_utc_datetime(value) -> Optional[datetime]:
    """Normalize MongoDB/Python timestamps to aware UTC; Mongo naive values are UTC."""
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return None
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    try:
        return value.astimezone(timezone.utc)
    except (OverflowError, ValueError):
        return None

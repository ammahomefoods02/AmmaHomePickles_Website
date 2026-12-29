from datetime import datetime, timezone
from zoneinfo import ZoneInfo


def _coupon_datetime_utc(value):
    """Parse coupon dates; naive API strings are IST, naive Mongo dates are UTC."""
    if isinstance(value, datetime):
        parsed = value
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
    elif isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ZoneInfo("Asia/Kolkata"))
    else:
        return None
    try:
        return parsed.astimezone(timezone.utc)
    except (OverflowError, ValueError):
        return None


def coupon_schedule_error(coupon: dict, current_time: datetime) -> str | None:
    """Return a fail-closed validation message when a coupon is outside its window."""
    current = current_time
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    current = current.astimezone(timezone.utc)

    raw_start = coupon.get("starts_at")
    raw_end = coupon.get("ends_at")
    start = _coupon_datetime_utc(raw_start) if raw_start not in (None, "") else None
    end = _coupon_datetime_utc(raw_end) if raw_end not in (None, "") else None

    if raw_start not in (None, "") and start is None:
        return "Coupon schedule is invalid."
    if raw_end not in (None, "") and end is None:
        return "Coupon schedule is invalid."
    if start and end and start > end:
        return "Coupon schedule is invalid."
    if start and current < start:
        return "Coupon is not active yet."
    if end and current > end:
        return "Coupon has expired."
    return None

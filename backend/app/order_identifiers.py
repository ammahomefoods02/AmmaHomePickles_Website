"""High-entropy, customer-facing order identifiers."""
import secrets
from datetime import datetime
from zoneinfo import ZoneInfo


def generate_order_number(at=None):
    india = ZoneInfo("Asia/Kolkata")
    timestamp = at or datetime.now(india)
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=india)
    return f"AHF-{timestamp.astimezone(india):%Y%m%d}-{secrets.token_hex(8).upper()}"

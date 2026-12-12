"""Safe serialization helpers for MongoDB documents returned by API routes."""
import re
from datetime import datetime


_PRIVATE_RESPONSE_KEY_PARTS = (
    "password",
    "passwd",
    "passphrase",
    "secret",
    "otp",
    "token",
    "credential",
    "privatekey",
    "apikey",
    "authorization",
    "cookie",
    "csrfhash",
    "sessionhash",
    "recoverycode",
)


def _is_private_response_key(key):
    normalized = re.sub(r"[^a-z0-9]", "", str(key).lower())
    return any(part in normalized for part in _PRIVATE_RESPONSE_KEY_PARTS)


def clean_doc(obj):
    """Convert MongoDB values and recursively omit private credential fields.

    Explicit response values, such as a newly generated top-level CSRF token,
    remain unaffected when they are returned separately from database documents.
    """
    from bson import ObjectId

    if isinstance(obj, ObjectId):
        return str(obj)

    if isinstance(obj, datetime):
        return obj.isoformat()

    if isinstance(obj, dict):
        return {
            str(key): clean_doc(value)
            for key, value in obj.items()
            if not _is_private_response_key(key)
        }

    if isinstance(obj, (list, tuple)):
        return [clean_doc(value) for value in obj]

    return obj

"""Safe serialization helpers for MongoDB documents returned by API routes."""
import re
from datetime import datetime


# Match complete normalized field names rather than arbitrary substrings. This
# avoids dropping legitimate fields such as token_status or otp_enabled.
_PRIVATE_RESPONSE_KEYS = frozenset({
    "password", "passwordhash", "hashedpassword", "passwd", "passphrase",
    "secret", "admin2fasecret", "twofactorsecret", "totpsecret",
    "apisecret", "razorpaykeysecret", "webhooksecret", "vapidprivatekey",
    "otp", "otpcode", "otphash", "verificationcode",
    "emailverificationcode", "phoneverificationcode",
    "token", "accesstoken", "refreshtoken", "sessiontoken", "tokenhash",
    "setuptoken", "challengetoken", "resettoken", "csrftoken",
    "credential", "credentials", "privatekey", "apikey",
    "authorization", "cookie", "auth",
    "csrfhash", "csrfhashes", "sessionhash", "sessionhashes",
    "recoverycode", "recoverycodes", "recoverycodehashes",
})


def _normalized_key(key):
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def _is_private_response_key(key):
    """Return True only for explicitly identified credential/secret fields."""
    return _normalized_key(key) in _PRIVATE_RESPONSE_KEYS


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

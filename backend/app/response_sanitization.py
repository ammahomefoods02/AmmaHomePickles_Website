"""Safe serialization helpers for MongoDB documents returned by API routes."""
import re
from datetime import datetime, timezone


# Normalize punctuation/case, then match known credential field names. A small
# set of suffix/pattern checks catches versioned or scoped secret fields while
# leaving ordinary status/metadata fields such as token_status intact.
_PRIVATE_RESPONSE_KEYS = frozenset({
    "password", "passwordhash", "hashedpassword", "passwd", "passphrase",
    "secret", "secretkey", "clientsecret", "clientsecretkey",
    "admin2fasecret", "admin2fapendingsecret", "twofactorsecret", "totpsecret",
    "apisecret", "razorpaykeysecret", "webhooksecret", "vapidprivatekey",
    "otp", "otpcode", "otphash", "verificationcode",
    "emailverificationcode", "phoneverificationcode",
    "token", "accesstoken", "refreshtoken", "sessiontoken", "tokenhash",
    "setuptoken", "challengetoken", "resettoken", "passwordresettoken",
    "csrftoken", "googleidtoken", "idtoken", "oauthaccesstoken",
    "oauthrefreshtoken",
    "credential", "credentials", "privatekey", "apikey",
    "authorization", "cookie", "auth",
    "csrfhash", "csrfhashes", "sessionhash", "sessionhashes",
    "recoverycode", "recoverycodes", "recoverycodehashes",
    "admin2farecoveryhashes", "admin2farecoverycodes",
})


def _normalized_key(key):
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def _is_private_response_key(key):
    """Return True for explicitly identified credentials and secret material."""
    normalized = _normalized_key(key)
    return (
        normalized in _PRIVATE_RESPONSE_KEYS
        or normalized.endswith("secret")
        or normalized.endswith("privatekey")
        or normalized.endswith("tokenhash")
        or normalized.endswith("csrfhash")
        or normalized.endswith("sessionhash")
        or normalized.endswith("recoverycodehashes")
    )


def clean_doc(obj):
    """Convert MongoDB values and recursively omit private credential fields.

    Explicit response values, such as a newly generated top-level CSRF token,
    remain unaffected when they are returned separately from database documents.
    """
    from bson import ObjectId

    if isinstance(obj, ObjectId):
        return str(obj)

    if isinstance(obj, datetime):
        # PyMongo naive datetimes represent UTC. Always return explicit UTC ISO-8601.
        if obj.tzinfo is None:
            obj = obj.replace(tzinfo=timezone.utc)
        return obj.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")

    if isinstance(obj, dict):
        return {
            str(key): clean_doc(value)
            for key, value in obj.items()
            if not _is_private_response_key(key)
        }

    if isinstance(obj, (list, tuple)):
        return [clean_doc(value) for value in obj]

    return obj

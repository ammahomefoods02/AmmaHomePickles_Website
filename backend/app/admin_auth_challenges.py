"""Single-use storage helpers for short-lived Admin 2FA challenges."""
import hashlib
from datetime import datetime


def challenge_record_id(jti: str) -> str:
    """Return a one-way database identifier for a signed challenge ID."""
    if not isinstance(jti, str) or not jti:
        raise ValueError("A challenge ID is required")
    return hashlib.sha256(jti.encode("utf-8")).hexdigest()


def _challenge_filter(jti: str, user_id, at: datetime) -> dict:
    return {
        "_id": challenge_record_id(jti),
        "user_id": str(user_id),
        "expires_at": {"$gt": at},
    }


def challenge_is_active(collection, jti: str, user_id, at: datetime) -> bool:
    """Check that a challenge exists, belongs to this user, and has not expired."""
    if not isinstance(jti, str) or not jti:
        return False
    return collection.find_one(_challenge_filter(jti, user_id, at)) is not None


def consume_challenge(collection, jti: str, user_id, at: datetime) -> bool:
    """Atomically delete a valid challenge so it cannot create another session."""
    if not isinstance(jti, str) or not jti:
        return False
    result = collection.delete_one(_challenge_filter(jti, user_id, at))
    return result.deleted_count == 1

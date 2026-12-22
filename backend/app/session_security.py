"""Revocation helpers for server-managed browser and mobile sessions."""


def revoke_user_sessions(sessions_collection, user_id: str, revoked_at, reason: str) -> int:
    """Revoke all currently active sessions belonging to one canonical user ID."""
    result = sessions_collection.update_many(
        {"user_id": str(user_id), "revoked_at": None},
        {"$set": {"revoked_at": revoked_at, "revocation_reason": reason}},
    )
    return int(result.modified_count)

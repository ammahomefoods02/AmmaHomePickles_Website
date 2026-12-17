from pymongo import ReturnDocument


def increment_otp_attempt(collection, record_id, now, attempts_field="verification_attempts"):
    """Atomically claim one of the allowed verification attempts."""
    return collection.find_one_and_update(
        {
            "_id": record_id,
            "used": False,
            "expires_at": {"$gt": now},
            attempts_field: {"$lt": 5},
        },
        {"$inc": {attempts_field: 1}},
        return_document=ReturnDocument.AFTER,
    )


def consume_otp(collection, record_id, now, otp_hash):
    """Atomically consume a matching, unexpired OTP exactly once."""
    return collection.find_one_and_update(
        {
            "_id": record_id,
            "used": False,
            "expires_at": {"$gt": now},
            "otp_hash": otp_hash,
        },
        {"$set": {"used": True, "used_at": now}},
        return_document=ReturnDocument.AFTER,
    )

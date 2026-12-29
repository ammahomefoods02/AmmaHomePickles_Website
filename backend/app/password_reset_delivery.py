class PasswordResetEmailDeliveryError(Exception):
    def __init__(self, status_code=502):
        super().__init__("Password reset email was not accepted")
        self.status_code = status_code


def issue_password_reset_otp(collection, record, email_sender, supplementary_senders=()):
    """Persist an OTP only when its primary email channel accepts the message.

    Existing valid codes are retained if email delivery fails. After email
    acceptance, older codes are retired. Supplementary channel failures never
    invalidate an OTP already sent through the primary channel.
    """
    inserted = collection.insert_one(dict(record))
    try:
        accepted = bool(email_sender())
    except Exception as exc:
        status = getattr(exc, "status_code", None)
        collection.delete_one({"_id": inserted.inserted_id})
        raise PasswordResetEmailDeliveryError(503 if status == 503 else 502) from exc
    if not accepted:
        collection.delete_one({"_id": inserted.inserted_id})
        raise PasswordResetEmailDeliveryError(502)

    try:
        collection.delete_many({
            "email": record["email"],
            "_id": {"$ne": inserted.inserted_id},
        })
    except Exception:
        # Email has already been accepted. A cleanup failure must not report
        # delivery failure and cause the customer to discard a valid OTP.
        pass

    outcomes = []
    for sender in supplementary_senders:
        try:
            outcomes.append(bool(sender()))
        except Exception:
            outcomes.append(False)
    return {"email": True, "supplementary": outcomes}

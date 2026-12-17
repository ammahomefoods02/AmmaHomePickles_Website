import unittest
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument

from app.otp_security import increment_otp_attempt, consume_otp


class FakeOtpCollection:
    def __init__(self, record):
        self.record = dict(record)

    def find_one_and_update(self, query, update, return_document=None):
        if return_document != ReturnDocument.AFTER:
            raise AssertionError("OTP updates must return the updated document")
        record = self.record
        if record.get("_id") != query["_id"] or record.get("used") is not False:
            return None
        if not record.get("expires_at") > query["expires_at"]["$gt"]:
            return None
        for field, condition in query.items():
            if isinstance(condition, dict) and "$lt" in condition:
                if not record.get(field, 0) < condition["$lt"]:
                    return None
            elif isinstance(condition, dict) and "$gt" in condition:
                continue
            elif field not in {"_id", "used", "expires_at"} and record.get(field) != condition:
                return None
        for field, amount in update.get("$inc", {}).items():
            record[field] = record.get(field, 0) + amount
        record.update(update.get("$set", {}))
        return dict(record)


class OtpSecurityTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 17, tzinfo=timezone.utc)
        self.collection = FakeOtpCollection({
            "_id": "otp-1",
            "used": False,
            "expires_at": self.now + timedelta(minutes=10),
            "verification_attempts": 0,
            "otp_hash": "digest",
        })

    def test_attempt_counter_is_atomic_and_stops_at_five(self):
        for expected in range(1, 6):
            result = increment_otp_attempt(self.collection, "otp-1", self.now)
            self.assertEqual(result["verification_attempts"], expected)
        self.assertIsNone(increment_otp_attempt(self.collection, "otp-1", self.now))

    def test_expired_otp_cannot_consume_attempt(self):
        self.collection.record["expires_at"] = self.now - timedelta(seconds=1)
        self.assertIsNone(increment_otp_attempt(self.collection, "otp-1", self.now))
        self.assertEqual(self.collection.record["verification_attempts"], 0)

    def test_otp_is_consumed_once(self):
        first = consume_otp(self.collection, "otp-1", self.now, "digest")
        self.assertTrue(first["used"])
        self.assertIsNone(consume_otp(self.collection, "otp-1", self.now, "digest"))

    def test_wrong_digest_cannot_consume_otp(self):
        self.assertIsNone(consume_otp(self.collection, "otp-1", self.now, "wrong"))
        self.assertFalse(self.collection.record["used"])

    def test_expired_otp_cannot_be_consumed(self):
        self.collection.record["expires_at"] = self.now - timedelta(seconds=1)
        self.assertIsNone(consume_otp(self.collection, "otp-1", self.now, "digest"))


if __name__ == "__main__":
    unittest.main()

import unittest
from datetime import datetime, timedelta, timezone

from app.admin_auth_challenges import (
    challenge_record_id,
    challenge_is_active,
    consume_challenge,
)


class FakeDeleteResult:
    def __init__(self, deleted_count):
        self.deleted_count = deleted_count


class FakeChallengeCollection:
    def __init__(self):
        self.records = {}

    def insert(self, jti, user_id, expires_at):
        self.records[challenge_record_id(jti)] = {
            "_id": challenge_record_id(jti),
            "user_id": str(user_id),
            "expires_at": expires_at,
        }

    def find_one(self, query):
        record = self.records.get(query["_id"])
        if not record or record["user_id"] != query["user_id"]:
            return None
        if not record["expires_at"] > query["expires_at"]["$gt"]:
            return None
        return record

    def delete_one(self, query):
        record = self.find_one(query)
        if record is None:
            return FakeDeleteResult(0)
        del self.records[query["_id"]]
        return FakeDeleteResult(1)


class AdminAuthChallengeTests(unittest.TestCase):
    def setUp(self):
        self.collection = FakeChallengeCollection()
        self.now = datetime(2026, 12, 12, tzinfo=timezone.utc)
        self.collection.insert("random-challenge-id", "admin-1", self.now + timedelta(minutes=5))

    def test_database_identifier_is_one_way_hash(self):
        value = challenge_record_id("random-challenge-id")
        self.assertNotEqual(value, "random-challenge-id")
        self.assertEqual(len(value), 64)

    def test_challenge_is_bound_to_user(self):
        self.assertTrue(challenge_is_active(
            self.collection, "random-challenge-id", "admin-1", self.now
        ))
        self.assertFalse(challenge_is_active(
            self.collection, "random-challenge-id", "admin-2", self.now
        ))

    def test_expired_challenge_is_not_active_or_consumable(self):
        expired = self.now - timedelta(seconds=1)
        self.collection.insert("expired-id", "admin-1", expired)
        self.assertFalse(challenge_is_active(
            self.collection, "expired-id", "admin-1", self.now
        ))
        self.assertFalse(consume_challenge(
            self.collection, "expired-id", "admin-1", self.now
        ))

    def test_successful_consumption_is_single_use(self):
        self.assertTrue(consume_challenge(
            self.collection, "random-challenge-id", "admin-1", self.now
        ))
        self.assertFalse(challenge_is_active(
            self.collection, "random-challenge-id", "admin-1", self.now
        ))
        self.assertFalse(consume_challenge(
            self.collection, "random-challenge-id", "admin-1", self.now
        ))

    def test_missing_challenge_id_is_rejected(self):
        self.assertFalse(challenge_is_active(self.collection, "", "admin-1", self.now))
        self.assertFalse(consume_challenge(self.collection, None, "admin-1", self.now))


if __name__ == "__main__":
    unittest.main()

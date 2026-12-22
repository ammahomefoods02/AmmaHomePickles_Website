import unittest
from datetime import datetime, timezone

from app.session_security import revoke_user_sessions


class FakeSessions:
    def __init__(self, records):
        self.records = [dict(row) for row in records]

    def update_many(self, query, update):
        matched = 0
        for row in self.records:
            if row.get("user_id") == query["user_id"] and row.get("revoked_at") is None:
                row.update(update["$set"])
                matched += 1
        return type("Result", (), {"modified_count": matched})()


class SessionRevocationTests(unittest.TestCase):
    def test_revokes_browser_and_mobile_sessions_for_same_user(self):
        sessions = FakeSessions([
            {"user_id": "user-a", "mobile_bearer": True, "revoked_at": None},
            {"user_id": "user-a", "mobile_bearer": False, "revoked_at": None},
            {"user_id": "user-b", "revoked_at": None},
            {"user_id": "user-a", "revoked_at": datetime(2026, 1, 1, tzinfo=timezone.utc)},
        ])
        revoked_at = datetime(2026, 12, 22, tzinfo=timezone.utc)

        count = revoke_user_sessions(sessions, "user-a", revoked_at, "password_reset")

        self.assertEqual(count, 2)
        self.assertTrue(all(
            row["revoked_at"] == revoked_at
            for row in sessions.records[:2]
        ))
        self.assertEqual(sessions.records[2]["revoked_at"], None)
        self.assertEqual(sessions.records[3]["revoked_at"], datetime(2026, 1, 1, tzinfo=timezone.utc))
        self.assertNotIn("revocation_reason", sessions.records[3])

    def test_does_not_revoke_another_users_sessions(self):
        sessions = FakeSessions([{"user_id": "user-b", "revoked_at": None}])
        self.assertEqual(
            revoke_user_sessions(sessions, "user-a", datetime.now(timezone.utc), "password_reset"),
            0,
        )


if __name__ == "__main__":
    unittest.main()

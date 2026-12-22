import unittest
from pathlib import Path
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
    def test_password_reset_revokes_sessions_before_password_write(self):
        source = (Path(__file__).resolve().parents[1] / "app" / "main.py").read_text(encoding="utf-8")
        reset = source.split("def reset_password(", 1)[1].split('@app.get("/api/products")', 1)[0]
        self.assertLess(
            reset.index('revoke_user_sessions(db.sessions'),
            reset.index("result = db.users.update_one("),
        )

    def test_revokes_all_active_sessions_for_target_user(self):
        sessions = FakeSessions([
            {"user_id": "user-a", "mobile_bearer": True, "revoked_at": None},
            {"user_id": "user-a", "mobile_bearer": False, "revoked_at": None},
            {"user_id": "user-b", "revoked_at": None},
            {"user_id": "user-a", "revoked_at": datetime(2026, 1, 1, tzinfo=timezone.utc)},
        ])
        when = datetime(2026, 12, 23, tzinfo=timezone.utc)
        self.assertEqual(revoke_user_sessions(sessions, "user-a", when, "password_reset"), 2)
        self.assertEqual([row["revoked_at"] for row in sessions.records[:2]], [when, when])
        self.assertIsNone(sessions.records[2]["revoked_at"])
        self.assertNotIn("revocation_reason", sessions.records[3])

    def test_zero_matches_is_safe(self):
        sessions = FakeSessions([])
        self.assertEqual(revoke_user_sessions(sessions, "user-a", datetime.now(timezone.utc), "password_reset"), 0)


if __name__ == "__main__":
    unittest.main()

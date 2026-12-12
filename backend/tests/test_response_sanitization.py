import unittest
from datetime import datetime, timezone

from app.response_sanitization import clean_doc


class CleanDocumentTests(unittest.TestCase):
    def test_removes_sensitive_fields_recursively(self):
        source = {
            "_id": "user-1",
            "name": "Customer",
            "password_hash": "hash",
            "admin_2fa_secret": "totp-secret",
            "recovery_code_hashes": ["recovery-hash"],
            "profile": {
                "email": "customer@example.com",
                "session_token": "session-secret",
                "csrf_hashes": ["csrf-hash"],
            },
            "events": [
                {"status": "created", "otp_hash": "otp-hash"},
            ],
        }

        self.assertEqual(
            clean_doc(source),
            {
                "_id": "user-1",
                "name": "Customer",
                "profile": {"email": "customer@example.com"},
                "events": [{"status": "created"}],
            },
        )

    def test_preserves_safe_values_and_converts_datetime(self):
        created = datetime(2026, 12, 12, tzinfo=timezone.utc)
        result = clean_doc({"name": "Customer", "created_at": created})

        self.assertEqual(result["name"], "Customer")
        self.assertEqual(result["created_at"], created.isoformat())

    def test_handles_lists_and_tuples(self):
        self.assertEqual(
            clean_doc(({"access_token": "hidden", "status": "ok"},)),
            [{"status": "ok"}],
        )


if __name__ == "__main__":
    unittest.main()

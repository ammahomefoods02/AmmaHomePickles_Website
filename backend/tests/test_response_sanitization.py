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
            "admin_2fa_pending_secret": "pending-secret",
            "admin_2fa_recovery_hashes": ["recovery-hash"],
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

    def test_preserves_legitimate_fields_containing_sensitive_words(self):
        source = {
            "token_status": "verified",
            "otp_enabled": True,
            "password_reset_required": False,
            "notification": "Order update",
            "status": "active",
        }

        self.assertEqual(clean_doc(source), source)

    def test_removes_case_and_separator_variants(self):
        source = {
            "PasswordHash": "hidden",
            "ADMIN_2FA_SECRET": "hidden",
            "Refresh-Token": "hidden",
            "safe_label": "visible",
        }

        self.assertEqual(clean_doc(source), {"safe_label": "visible"})


if __name__ == "__main__":
    unittest.main()

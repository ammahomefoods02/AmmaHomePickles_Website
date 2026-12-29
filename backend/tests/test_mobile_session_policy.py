import unittest

from app.mobile_session_policy import mobile_session_role, mobile_session_is_valid


class MobileSessionPolicyTests(unittest.TestCase):
    def test_customer_mobile_session_is_allowed(self):
        self.assertEqual(mobile_session_role({"role": "customer"}), "customer")
        self.assertTrue(mobile_session_is_valid("customer", "customer", "customer", False))

    def test_legacy_customer_without_role_remains_compatible(self):
        self.assertEqual(mobile_session_role({}), "customer")
        self.assertTrue(mobile_session_is_valid("customer", "customer", None, False))

    def test_admin_mobile_session_requires_enabled_two_factor(self):
        self.assertIsNone(mobile_session_role({"role": "admin", "admin_2fa_enabled": False}))
        self.assertEqual(
            mobile_session_role({"role": "admin", "admin_2fa_enabled": True}),
            "admin",
        )
        self.assertTrue(mobile_session_is_valid("admin", "admin", "admin", True))
        self.assertFalse(mobile_session_is_valid("admin", "admin", "admin", False))

    def test_mobile_session_rejects_role_mismatch_or_unknown_role(self):
        self.assertFalse(mobile_session_is_valid("admin", "customer", "admin", True))
        self.assertFalse(mobile_session_is_valid("customer", "customer", "admin", True))
        self.assertFalse(mobile_session_is_valid("superadmin", "superadmin", "superadmin", True))


if __name__ == "__main__":
    unittest.main()

import unittest

from app.rate_limiting import should_bypass_rate_limit


class RateLimitPreflightTests(unittest.TestCase):
    def test_options_preflight_does_not_consume_rate_limit_budget(self):
        self.assertTrue(should_bypass_rate_limit("OPTIONS"))
        self.assertTrue(should_bypass_rate_limit("options"))

    def test_actual_requests_remain_rate_limited(self):
        for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            with self.subTest(method=method):
                self.assertFalse(should_bypass_rate_limit(method))


if __name__ == "__main__":
    unittest.main()

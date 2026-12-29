import unittest
from datetime import datetime, timezone

from app.coupon_schedule import coupon_schedule_error


class CouponScheduleTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 29, 6, 30, tzinfo=timezone.utc)

    def test_naive_admin_datetime_string_is_interpreted_as_india_time(self):
        self.assertIsNone(coupon_schedule_error(
            {"starts_at": "2026-12-29T12:00"},
            self.now,
        ))
        self.assertEqual(
            coupon_schedule_error({"starts_at": "2026-12-29T12:01"}, self.now),
            "Coupon is not active yet.",
        )

    def test_naive_mongodb_datetime_is_interpreted_as_utc(self):
        self.assertEqual(
            coupon_schedule_error(
                {"starts_at": datetime(2026, 12, 29, 6, 31)},
                self.now,
            ),
            "Coupon is not active yet.",
        )

    def test_expired_and_invalid_windows_fail_closed(self):
        self.assertEqual(
            coupon_schedule_error({"ends_at": "2026-12-29T11:59"}, self.now),
            "Coupon has expired.",
        )
        self.assertEqual(
            coupon_schedule_error({"starts_at": "not-a-date"}, self.now),
            "Coupon schedule is invalid.",
        )
        self.assertEqual(
            coupon_schedule_error({
                "starts_at": "2026-12-30T12:00",
                "ends_at": "2026-12-29T12:00",
            }, self.now),
            "Coupon schedule is invalid.",
        )

    def test_coupon_without_schedule_is_available(self):
        self.assertIsNone(coupon_schedule_error({}, self.now))


if __name__ == "__main__":
    unittest.main()

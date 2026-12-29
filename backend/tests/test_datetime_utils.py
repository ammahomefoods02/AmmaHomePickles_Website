import unittest
from datetime import datetime, timedelta, timezone

from app.datetime_utils import as_utc_datetime


class DateTimeUtilsTests(unittest.TestCase):
    def test_naive_datetime_is_treated_as_utc(self):
        value = datetime(2026, 12, 29, 12, 0)
        self.assertEqual(as_utc_datetime(value), value.replace(tzinfo=timezone.utc))

    def test_aware_datetime_is_converted_to_utc(self):
        value = datetime(2026, 12, 29, 17, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
        self.assertEqual(as_utc_datetime(value), datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc))

    def test_iso_string_is_parsed(self):
        self.assertEqual(as_utc_datetime("2026-12-29T12:00:00Z"), datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc))

    def test_naive_iso_string_is_utc(self):
        self.assertEqual(as_utc_datetime("2026-12-29T12:00:00"), datetime(2026, 12, 29, 12, 0, tzinfo=timezone.utc))

    def test_invalid_values_return_none(self):
        for value in (None, "", "not-a-date", 123):
            self.assertIsNone(as_utc_datetime(value))


if __name__ == "__main__":
    unittest.main()

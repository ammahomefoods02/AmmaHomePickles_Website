import unittest
from datetime import datetime, timezone, timedelta

from app.datetime_utils import as_utc_datetime


class DateTimeUtilsTests(unittest.TestCase):
    def test_naive_mongo_datetime_is_treated_as_utc(self):
        value = datetime(2026, 12, 29, 7, 0, 0)
        self.assertEqual(as_utc_datetime(value), value.replace(tzinfo=timezone.utc))

    def test_aware_datetime_is_converted_to_utc(self):
        offset = timezone(timedelta(hours=5, minutes=30))
        value = datetime(2026, 12, 29, 12, 30, 0, tzinfo=offset)
        self.assertEqual(as_utc_datetime(value), datetime(2026, 12, 29, 7, 0, 0, tzinfo=timezone.utc))

    def test_iso_timestamp_is_normalized(self):
        self.assertEqual(
            as_utc_datetime("2026-12-29T12:30:00+05:30"),
            datetime(2026, 12, 29, 7, 0, 0, tzinfo=timezone.utc),
        )

    def test_invalid_values_return_none(self):
        for value in (None, "", "not-a-date", 123, object()):
            self.assertIsNone(as_utc_datetime(value))


if __name__ == "__main__":
    unittest.main()

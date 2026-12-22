import re
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from app.order_identifiers import generate_order_number


class OrderIdentifierTests(unittest.TestCase):
    def test_order_number_uses_64_bit_random_suffix(self):
        fixed = datetime(2026, 12, 22, 12, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
        first = generate_order_number(fixed)
        second = generate_order_number(fixed)
        pattern = r"^AHF-20261222-[A-F0-9]{16}$"
        self.assertRegex(first, pattern)
        self.assertRegex(second, pattern)
        self.assertNotEqual(first, second)


if __name__ == "__main__":
    unittest.main()

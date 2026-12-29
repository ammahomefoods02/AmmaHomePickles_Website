import unittest

from app.money_utils import round_rupees, rupees_to_paise


class MoneyUtilsTests(unittest.TestCase):
    def test_rupees_to_paise_does_not_truncate_binary_floats(self):
        self.assertEqual(rupees_to_paise(0.29), 29)
        self.assertEqual(rupees_to_paise(120.999999), 12100)
        self.assertEqual(rupees_to_paise(1.01), 101)

    def test_rounding_uses_half_up_to_two_decimal_places(self):
        self.assertEqual(round_rupees(12.345), 12.35)
        self.assertEqual(round_rupees(12.344), 12.34)

    def test_invalid_amounts_are_rejected(self):
        for value in ("not-a-number", float("nan"), float("inf"), -0.01):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    rupees_to_paise(value)


if __name__ == "__main__":
    unittest.main()

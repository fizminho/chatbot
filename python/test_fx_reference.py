import unittest
from fx_reference import combined_myr_display


class FxReferenceTests(unittest.TestCase):
    def test_combines_usd_conversion_and_native_myr(self):
        result = combined_myr_display(100, 250, 4.2)
        self.assertEqual(result["usd_converted_myr"], 420.0)
        self.assertEqual(result["combined_myr"], 670.0)

    def test_incomplete_or_invalid_inputs_are_withheld(self):
        self.assertIsNone(combined_myr_display(None, 100, 4.2))
        self.assertIsNone(combined_myr_display(100, None, 4.2))
        self.assertIsNone(combined_myr_display(100, 100, None))
        self.assertIsNone(combined_myr_display(-1, 100, 4.2))
        self.assertIsNone(combined_myr_display(100, 100, 0))
        self.assertIsNone(combined_myr_display(100, 100, 101))


if __name__ == "__main__":
    unittest.main()

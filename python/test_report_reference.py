import unittest
from report_reference import Position, compute_report_reference

class ComputeReportReferenceTests(unittest.TestCase):
    def test_native_currency_totals_and_missing_data(self):
        rows = [
            Position("A", "USD", 2, 100, 110, "equity", 90),
            Position("F", "MYR", 100, 1, 1.01, "mmf"),
            Position("B", "MYR", 10, 5, None, "equity", None),
        ]
        result = compute_report_reference(rows, {"USD": 20, "MYR": 5})
        self.assertAlmostEqual(result["USD"]["total_value"], 240)
        self.assertIsNone(result["MYR"]["total_value"])
        self.assertEqual(result["MYR"]["risk_eligible"], 1)
        self.assertEqual(result["MYR"]["risk_incomplete"], ["B"])

    def test_mmf_is_in_allocation_but_not_stop_risk(self):
        rows = [Position("F", "MYR", 100, 1, 1.02, "mmf")]
        result = compute_report_reference(rows, {})
        self.assertAlmostEqual(result["MYR"]["total_value"], 102)
        self.assertEqual(result["MYR"]["risk_eligible"], 0)
        self.assertEqual(result["MYR"]["worst_case_loss"], 0)

if __name__ == "__main__":
    unittest.main()

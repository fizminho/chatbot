import unittest
from accounting_v2_reference import (
    aggregate_dividends_reference,
    calculate_twr_reference,
    calculate_xirr_from_snapshots_reference,
    calculate_xirr_reference,
    replay_fifo_reference,
)

class AccountingV2ReferenceTests(unittest.TestCase):
    def test_fifo_capitalizes_buy_fee_and_deducts_sell_fee_with_fx_effects(self):
        result = replay_fifo_reference(
            "ABC", "USD", "2025-03-01", 6, 130, 4.7,
            [
                {"id": 1, "ticker": "ABC", "side": "buy", "qty": 10, "price": 100, "fee": 10,
                 "ts": "2025-01-01T10:00:00Z", "currency": "USD", "usdMyrRate": 4.5},
                {"id": 2, "ticker": "ABC", "side": "sell", "qty": 4, "price": 120, "fee": 4,
                 "ts": "2025-02-01T10:00:00Z", "currency": "USD", "usdMyrRate": 4.6},
            ],
            [],
        )
        self.assertTrue(result["history_complete"])
        self.assertAlmostEqual(result["realized_pnl_native"], 72)
        self.assertAlmostEqual(result["unrealized_pnl_native"], 174)
        self.assertAlmostEqual(result["realized_price_effect_myr"], 342)
        self.assertAlmostEqual(result["realized_fx_effect_myr"], 48)
        self.assertAlmostEqual(result["realized_sell_fees_myr"], 18.4)
        self.assertAlmostEqual(result["unrealized_price_effect_myr"], 783)
        self.assertAlmostEqual(result["unrealized_fx_effect_myr"], 156)

    def test_split_adjusts_pre_split_trade_and_ignores_future_split(self):
        trades = [{"id": 1, "ticker": "ABC", "side": "buy", "qty": 10, "price": 100,
                   "fee": 0, "ts": "2025-01-01"}]
        adjusted = replay_fifo_reference("ABC", "MYR", "2025-04-01", 20, 60, None,
                                         trades, [{"date": "2025-02-01", "ratio": 2}])
        self.assertTrue(adjusted["history_complete"])
        self.assertEqual(adjusted["split_adjusted_trade_count"], 1)
        future = replay_fifo_reference("ABC", "MYR", "2025-01-15", 10, 100, None,
                                       trades, [{"date": "2025-02-01", "ratio": 2}])
        self.assertTrue(future["history_complete"])
        self.assertEqual(future["split_adjusted_trade_count"], 0)

    def test_fifo_withholds_results_when_quantity_does_not_match(self):
        result = replay_fifo_reference(
            "ABC", "MYR", "2025-02-01", 20, 110, None,
            [{"id": 1, "ticker": "ABC", "side": "buy", "qty": 10, "price": 100,
              "fee": 0, "ts": "2025-01-01"}],
            [],
        )
        self.assertFalse(result["history_complete"])
        self.assertIsNone(result["realized_pnl_native"])

    def test_xirr_uses_actual_calendar_days(self):
        result = calculate_xirr_reference([
            {"date": "2025-01-01", "amount": -1000},
            {"date": "2026-01-01", "amount": 1100},
        ])
        self.assertIsNotNone(result)
        self.assertGreater(result, 0.09)
        self.assertLess(result, 0.11)
        self.assertIsNone(calculate_xirr_reference([
            {"date": "2025-01-01", "amount": -1000},
            {"date": "2026-01-01", "amount": -1100},
        ]))

    def test_twr_chain_links_period_returns_after_external_deposits(self):
        result = calculate_twr_reference([
            {"snapshotDate": "2025-01-01", "totalValue": 1000, "netExternalFlow": 0, "completeness": "complete"},
            {"snapshotDate": "2025-01-02", "totalValue": 1100, "netExternalFlow": 100, "completeness": "complete"},
            {"snapshotDate": "2025-01-03", "totalValue": 1155, "netExternalFlow": 0, "completeness": "complete"},
        ])
        self.assertEqual(result["status"], "ready")
        self.assertAlmostEqual(result["total_return_pct"], 5)

    def test_twr_withholds_metrics_when_snapshots_have_large_gaps(self):
        result = calculate_twr_reference([
            {"snapshotDate": "2025-01-01", "totalValue": 1000, "netExternalFlow": 0, "completeness": "complete"},
            {"snapshotDate": "2025-01-20", "totalValue": 1100, "netExternalFlow": 0, "completeness": "complete"},
        ])
        self.assertEqual(result["status"], "incomplete_data")

    def test_xirr_from_snapshots_uses_external_cash_flows(self):
        result = calculate_xirr_from_snapshots_reference([
            {"snapshotDate": "2025-01-01", "totalValue": 1000, "netExternalFlow": 0, "completeness": "complete"},
            {"snapshotDate": "2026-01-01", "totalValue": 1150, "netExternalFlow": 0, "completeness": "complete"},
        ], [{"date": "2025-06-01", "amount": 100}])
        self.assertIsNotNone(result)

    def test_xirr_withholds_when_latest_snapshot_is_incomplete(self):
        result = calculate_xirr_from_snapshots_reference([
            {"snapshotDate": "2025-01-01", "totalValue": 1000, "netExternalFlow": 0, "completeness": "complete"},
            {"snapshotDate": "2025-12-30", "totalValue": 1200, "netExternalFlow": 0, "completeness": "complete"},
            {"snapshotDate": "2025-12-31", "totalValue": None, "netExternalFlow": 0, "completeness": "incomplete"},
        ], [{"date": "2025-06-01", "amount": 100}])
        self.assertIsNone(result)

    def test_dividend_income_aggregates_net_amounts_and_excludes_future_payments(self):
        result = aggregate_dividends_reference([
            {"ticker": "AAA", "currency": "USD", "grossAmount": 10, "taxAmount": 1, "netAmount": 9, "payDate": "2025-02-01"},
            {"ticker": "AAA", "currency": "USD", "grossAmount": 5, "taxAmount": 0.5, "netAmount": 4.5, "payDate": "2025-03-01"},
            {"ticker": "BBB", "currency": "MYR", "grossAmount": 20, "taxAmount": 0, "netAmount": 20, "payDate": "2025-12-31"},
        ], "2025-06-01")
        self.assertEqual(len(result), 1)
        self.assertAlmostEqual(result[0]["netAmount"], 13.5)

if __name__ == "__main__":
    unittest.main()

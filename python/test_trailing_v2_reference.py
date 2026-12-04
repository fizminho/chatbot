import unittest
from trailing_v2_reference import update_trailing_v2

PREVIOUS={"ticker":"AAPL","quantity":10,"average_cost":100,"highest_close":120,"high_watermark_date":"2026-11-30",
          "highest_high":123,"high_watermark_high_date":"2026-11-30","highest_close_v2":120,"high_watermark_close_date":"2026-11-30","watermark_mode":"high","trailing_stop":110,"last_close":118,
          "last_candle_date":"2026-11-30","atr_multiplier":3,"updated_at":"yesterday"}
def run(**overrides):
    data={"ticker":"AAPL","quantity":10,"average_cost":100,"close":119,"high":121,"atr14":3,"technical_stop":108,
          "as_of":"2026-12-01","initial_risk_per_share":100,"tp1_filled":False,**overrides}
    return update_trailing_v2(data,PREVIOUS)

class TrailingV2ReferenceTests(unittest.TestCase):
    def test_high_watermark(self):
        r=run(high=126,close=120)
        self.assertEqual(r["highest_high"],126)
        self.assertEqual(r["candidate_chandelier"],117)
        self.assertEqual(r["state"]["high_watermark_high_date"],"2026-12-01")
    def test_added_lot_preserves_global_high(self):
        r=run(quantity=15,average_cost=105,close=112,high=114,new_lot_entry_price=112)
        self.assertEqual(r["reset_reason"],"added_shares")
        self.assertEqual(r["highest_high"],123)
        self.assertEqual(r["state"]["high_watermark_high_date"],"2026-11-30")
        self.assertEqual(r["lot_protective_stop"],103)
    def test_tp1_stage_tightens_and_floor(self):
        r=run(high=140,close=138,atr14=2,tp1_filled=True,initial_risk_per_share=20)
        self.assertEqual(r["atr_multiplier"],2)
        self.assertGreaterEqual(r["effective_stop"],100)
    def test_close_watermark_mode_uses_closes_not_intraday_highs(self):
        data={"ticker":"AAPL","quantity":10,"average_cost":100,"close":119,"high":126,"atr14":3,
              "technical_stop":108,"as_of":"2026-12-01","initial_risk_per_share":100,"tp1_filled":False,"watermark":"close"}
        result=update_trailing_v2(data)
        self.assertEqual(result["watermark_mode"],"close")
        self.assertEqual(result["watermark_value"],119)
        self.assertEqual(result["candidate_chandelier"],110)

    def test_historical_lifecycle_high_seeds_watermark(self):
        data={"ticker":"AAPL","quantity":10,"average_cost":100,"close":120,"high":122,"atr14":2,
              "technical_stop":108,"as_of":"2026-12-01","historical_highest_high":150,
              "historical_highest_high_date":"2026-11-15","initial_risk_per_share":10,"tp1_filled":False}
        result=update_trailing_v2(data)
        self.assertEqual(result["highest_high"],150)
        self.assertEqual(result["state"]["high_watermark_high_date"],"2026-11-15")

    def test_bursa_lot_stop_rounds_down_and_breakeven_floor_rounds_up(self):
        previous = dict(PREVIOUS, average_cost=100.01, highest_high=140, highest_close_v2=140,
                        initial_risk_per_share_v2=20, trailing_stop=80)
        data = {"ticker":"AAPL","quantity":10,"average_cost":100.01,"close":138,"high":140,
                "atr14":20,"technical_stop":80,"as_of":"2026-12-01","initial_risk_per_share":20,
                "tp1_filled":True,"new_lot_entry_price":100.01,"currency":"MYR",
                "asset_type":"equity","market":"BURSA"}
        result = update_trailing_v2(data, previous)
        self.assertEqual(result["effective_stop"], 100.02)
        self.assertEqual(result["lot_protective_stop"], 60.0)

    def test_out_of_order(self):
        r=run(as_of="2026-11-29",high=200,close=190)
        self.assertEqual(r["state"],PREVIOUS)
        self.assertFalse(r["changed"])
        self.assertEqual(run(as_of="2026-11-29",high=200,close=190,new_lot_entry_price=112,atr14=3)["lot_protective_stop"],103)
    def test_intraday_breach_flag(self):
        now=1796126400000
        r=run(regular_market_price=100,regular_market_time=now/1000-60,now_epoch_ms=now)
        self.assertTrue(r["intraday_stop_breach_possible"])
    def test_time_stop_requires_score(self):
        self.assertTrue(run(bars_held=35,decision_score=0,close=101,atr14=3)["time_stop_advisory"])
        self.assertFalse(run(bars_held=35,decision_score=None,close=101,atr14=3)["time_stop_advisory"])

if __name__=="__main__":
    unittest.main()

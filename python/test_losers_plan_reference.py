import unittest
from losers_plan_reference import build_losers_plan, get_loser_gap_buffer, get_loser_stop_anchor_low

def fixture(cause="market_wide"):
    candles=[{"high":100+i*.2+1,"low":100+i*.2-1,"close":100+i*.2,"volume":1000} for i in range(80)]
    return {"candles":candles,"drop":{"drop_cause":cause},"trend":{"trend_context":"pullback_in_uptrend","atr14":2,"stabilisation_count":2,"required_stabilisation_count":2},
            "sessions_since_drop":5,"earnings_event":False,"material_negative_news":False,"liquidity_passed":True,
            "relative_strength_ok":True,"capitulation_low":113.5,"gap_buffer":0,"tick_size":.01,"resistance_candidates":[180]}
class LosersPlanTests(unittest.TestCase):
    def test_five_session_stop_anchor_uses_lowest_low(self):
        candles=[{"low":12},{"low":10},{"low":11},{"low":9},{"low":13},{"low":8}]
        self.assertEqual(get_loser_stop_anchor_low(candles),8)
        candles[-1]["low"]=float("nan")
        self.assertIsNone(get_loser_stop_anchor_low(candles))
    def test_gap_buffer_is_half_historical_p95_gap(self):
        self.assertEqual(get_loser_gap_buffer(100,4),2)
        self.assertEqual(get_loser_gap_buffer(100,None),0)
        self.assertEqual(get_loser_gap_buffer(100,-1),0)

    def test_liquidity_gate(self):
        data=fixture();data["liquidity_passed"]=False
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"blocked_liquidity")
    def test_breakdown(self):
        data=fixture("drift_selloff");data["trend"]["trend_context"]="breakdown"
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"avoid_falling_knife")
    def test_negative_news_and_gap_wait(self):
        data=fixture("gap_event");data["material_negative_news"]=True
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"avoid_news_driven")
        data=fixture("gap_event");data["sessions_since_drop"]=2
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"avoid_news_driven")
    def test_unknown_news_fails_closed(self):
        data=fixture("gap_event");data["material_negative_news"]=None;data["sessions_since_drop"]=10
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"watch_only")
    def test_unexplained_gap_waits_five_sessions(self):
        data=fixture("gap_event");data["unexplained_gap"]=True;data["sessions_since_drop"]=4
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"avoid_news_driven")
    def test_volatility_halves_size(self):
        data=fixture("market_wide");data["high_vol"]=True
        self.assertEqual(build_losers_plan(data)["volatility_size_factor"],.5)
    def test_drift_needs_three(self):
        data=fixture("drift_selloff")
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"avoid_falling_knife")
    def test_capitulation_confirm(self):
        data=fixture("capitulation");data["candles"][-1]["close"]=100
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"watch_only")
    def test_no_structural_two_r_target(self):
        data=fixture();data["resistance_candidates"]=[120]
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"watch_only")
    def test_trigger_pending(self):
        data=fixture()
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"watch_trigger_pending")
    def test_invalid_history(self):
        data=fixture();data["candles"]=data["candles"][:59]
        self.assertEqual(build_losers_plan(data)["losers_verdict"],"insufficient_data")
if __name__=="__main__":unittest.main()

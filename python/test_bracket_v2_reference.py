import unittest
from math import isclose
from bracket_v2_reference import calculate_bracket_v2

def candles(n=80):
    result=[]
    for i in range(n):
        close=100+i*0.2
        result.append({"open":close-0.1,"high":close+0.5,"low":close-0.5,"close":close,"volume":1000})
    return result

BASE={"asset_type":"equity","currency":"USD","last":115.8,"average_cost":105,"atr14":2,
      "swing_low20":110,"candles":candles(),"regime":"TREND_UP"}

class BracketV2ReferenceTests(unittest.TestCase):
    def test_projection_and_gross_breakeven(self):
        r=calculate_bracket_v2(BASE)
        self.assertEqual(r["status"],"ready")
        self.assertGreater(r["stop_loss"],0)
        self.assertGreater(r["take_profit1"],BASE["last"])
        self.assertTrue(isclose(r["breakeven_win_rate_gross"],1/(1+r["risk_reward1"])))
    def test_bursa_price_bands(self):
        self.assertEqual(calculate_bracket_v2(dict(BASE,currency="MYR",last=0.8,average_cost=0.7,atr14=0.02,swing_low20=0.75))["volatility_class"],"normal")
    def test_otc_and_unknown_us_exchange_withhold_brackets(self):
        self.assertEqual(calculate_bracket_v2(dict(BASE, market="US_OTC"))["status"], "insufficient_data")
        self.assertEqual(calculate_bracket_v2(dict(BASE, market="UNKNOWN"))["status"], "insufficient_data")
        bursa_us = calculate_bracket_v2(dict(BASE, currency="USD", market="BURSA", last=20, average_cost=18, atr14=.5, swing_low20=18))
        self.assertEqual(bursa_us["status"], "ready")

    def test_cash_and_insufficient(self):
        self.assertEqual(calculate_bracket_v2(dict(BASE,asset_type="mmf"))["status"],"cash_equivalent")
        self.assertEqual(calculate_bracket_v2(dict(BASE,candles=[]))["status"],"insufficient_data")
    def test_open_position_reports_nearest_weak_resistance(self):
        data=dict(BASE,last=115.8,atr14=2,swing_low20=115.2)
        data["candles"]=candles()
        data["candles"][65]["high"]=116
        entry=calculate_bracket_v2(data)
        holding=calculate_bracket_v2(dict(data,target_policy="holding"))
        self.assertEqual(entry["status"],"no_clean_target")
        self.assertEqual(holding["status"],"ready")
        self.assertIsNotNone(holding["take_profit1"])
        self.assertLess(holding["risk_reward1"],0.75)

    def test_latest_confirmed_higher_low_sets_structure_support(self):
        data=dict(BASE,last=110,average_cost=100,atr14=2,swing_low20=105)
        data["candles"]=[{"high":111,"low":105 if i==79 else 100 if i==30 else 108 if i==60 else 109,"close":110} for i in range(80)]
        result=calculate_bracket_v2(data)
        self.assertEqual(result["recent_higher_low"],108)
        self.assertEqual(result["stop_basis"],"structure")
        self.assertEqual(result["stop_loss"],107.5)

    def test_loss_cap_binding(self):
        r=calculate_bracket_v2(dict(BASE,last=100,atr14=10,swing_low20=50,max_loss_pct=10,p95_abs_gap_pct=5))
        self.assertTrue(r["loss_cap_binding"])
        self.assertEqual(r["stop_basis"],"loss_cap")
    def test_measured_move_is_next_resistance_target(self):
        data=dict(BASE,last=110,average_cost=100,atr14=2,swing_low20=95,high52_week=140)
        data["candles"]=[{"high":115 if i==40 else 111 if i==79 else 100,
                          "low":108 if i==79 else 90,"close":110 if i==79 else 95} for i in range(80)]
        result=calculate_bracket_v2(data)
        self.assertEqual(result["target_method"],"structure")
        self.assertEqual(result["target2_method"],"measured_move")
        self.assertGreater(result["take_profit2"],result["take_profit1"])

    def test_second_target_is_capped_by_52_week_high(self):
        data=dict(BASE,last=110,average_cost=100,atr14=2,swing_low20=95,high52_week=120)
        data["candles"]=[{"high":115 if i==65 else 100,"low":90,"close":95} for i in range(80)]
        result=calculate_bracket_v2(data)
        self.assertLessEqual(result["take_profit2"],120)

    def test_too_close_structure_has_no_clean_target(self):
        data=dict(BASE,last=115.8,atr14=2,swing_low20=115.2)
        data["candles"]=candles()
        data["candles"][65]["high"]=116
        r=calculate_bracket_v2(data)
        self.assertEqual(r["status"],"no_clean_target")

if __name__=="__main__":
    unittest.main()

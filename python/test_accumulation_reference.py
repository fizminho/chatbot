import unittest
from accumulation_reference import advise_accumulation

class AccumulationTests(unittest.TestCase):
    def base(self, **changes):
        data=dict(freshness="fresh",asset_type="equity",current_price=100,stop_loss=90,take_profit1=120,reward_risk1=2,signal="Positive",rsi14=55,management_status="monitor",cash_after=500,projected_weight_pct=12,projected_quantity=15,fee=1)
        data.update(changes)
        return advise_accumulation(**data)
    def test_add_more_when_setup_and_fit_are_valid(self):
        self.assertEqual(self.base()["verdict"],"add_more")
    def test_never_average_down_after_stop_breach(self):
        self.assertEqual(self.base(current_price=89,management_status="stop_breached")["verdict"],"reduce_risk")
    def test_wait_on_negative_or_overbought_or_weak_reward(self):
        self.assertEqual(self.base(signal="Negative")["verdict"],"wait")
        self.assertEqual(self.base(rsi14=72)["verdict"],"wait")
        self.assertEqual(self.base(reward_risk1=.8)["verdict"],"wait")
    def test_hold_when_cash_or_concentration_is_exceeded(self):
        self.assertEqual(self.base(cash_after=-1)["verdict"],"hold")
        self.assertEqual(self.base(projected_weight_pct=26)["verdict"],"hold")
    def test_stale_and_mmf_are_not_eligible(self):
        self.assertEqual(self.base(freshness="stale")["verdict"],"insufficient_data")
        self.assertEqual(self.base(asset_type="mmf")["verdict"],"insufficient_data")
    def test_reports_total_position_stop_risk(self):
        self.assertEqual(self.base()["projected_stop_risk"],151)

if __name__ == "__main__":
    unittest.main()

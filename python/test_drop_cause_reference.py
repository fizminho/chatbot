import unittest
from drop_cause_reference import classify_drop_cause, classify_residual_drop_cause
def fixture(kind):
    stock,benchmark=[],[];close=market_close=100.0
    for i in range(80):
        date=f"2026-{1+(i//28):02d}-{1+(i%28):02d}"
        market_return=-.01 if i==79 and kind=="market" else (.001 if i%2 else -.001)
        stock_return=(-.01 if kind=="market" else -.12) if i==79 else market_return+(i%3-1)*.0001
        next_market,next_close=market_close*(1+market_return),close*(1+stock_return)
        open_price=close*.89 if i==79 and kind=="gap" else close
        low=next_close*.99 if i==79 and kind=="capitulation" else next_close*.97 if i==79 else min(close,next_close)*.999
        high=close if i==79 and kind=="capitulation" else max(open_price,next_close)*1.01 if i==79 else max(close,next_close)*1.001
        volume=5000 if i==79 and kind=="capitulation" else 3000 if i==79 and kind=="gap" else 1000
        stock.append({"date":date,"open":open_price,"high":high,"low":low,"close":next_close,"volume":volume})
        benchmark.append({"date":date,"open":market_close,"high":max(market_close,next_market)*1.001,"low":min(market_close,next_market)*.999,"close":next_market,"volume":1000})
        close,market_close=next_close,next_market
    return stock,benchmark
class DropCauseReferenceTests(unittest.TestCase):
    def test_market_wide(self):
        stock,benchmark=fixture("market");self.assertEqual(classify_drop_cause(stock,benchmark)["drop_cause"],"market_wide")
    def test_gap_event(self):
        stock,benchmark=fixture("gap");self.assertEqual(classify_drop_cause(stock,benchmark)["drop_cause"],"gap_event")
    def test_drift_selloff(self):
        stock,benchmark=fixture("drift");self.assertEqual(classify_drop_cause(stock,benchmark)["drop_cause"],"drift_selloff")
    def test_capitulation(self):
        stock,benchmark=fixture("capitulation");self.assertEqual(classify_drop_cause(stock,benchmark)["drop_cause"],"capitulation")
    def test_residual_cause_severity_is_monotonic(self):
        z_values=(0,-1,-1.49,-1.5,-1.75,-1.99,-2,-2.5,-3,-4)
        cases=((.8,2.5,False),(.2,1.2,False),(None,3.5,True),(None,.8,False))
        severity=lambda cause: 0 if cause=="market_wide" else 1 if cause=="unclassified" else 2
        for gap_share,rel_volume,lower_quarter in cases:
            prior=-1
            for z in z_values:
                current=severity(classify_residual_drop_cause(z,gap_share,rel_volume,lower_quarter))
                self.assertGreaterEqual(current,prior);prior=current
    def test_missing_or_nonfinite_residual_is_unclassified(self):
        self.assertEqual(classify_residual_drop_cause(None,1,5,True),"unclassified")
        self.assertEqual(classify_residual_drop_cause(float("nan"),1,5,True),"unclassified")
    def test_missing_benchmark_fails_closed(self):
        stock,_=fixture("drift");result=classify_drop_cause(stock,None)
        self.assertFalse(result["benchmark_available"]);self.assertIsNone(result["residual_z"])
        self.assertIn(result["drop_cause"],("large_unexplained","unclassified"))
if __name__=="__main__":unittest.main()

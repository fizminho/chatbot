import unittest
from losers_outcomes_reference import calculate_loser_outcomes

def fixture():
    stock=[{"date":f"2026-12-{5+i:02d}","high":102+i,"low":98+i,"close":101+i} for i in range(22)]
    benchmark=[{"date":"2026-12-04","high":100,"low":100,"close":100}]+[{"date":f"2026-12-{5+i:02d}","high":100.2+i*.2,"low":99.2+i*.2,"close":100.2+i*.2} for i in range(22)]
    return {"as_of_date":"2026-12-04","decision_close":100,"stop":95,"stock_candles":stock,"benchmark_candles":benchmark,"resolved_at":"2026-12-31T00:00:00Z"}
class LoserOutcomeTests(unittest.TestCase):
    def test_strictly_after_decision_date(self):
        data=fixture();data["stock_candles"].insert(0,{"date":"2026-12-04","high":100,"low":80,"close":90})
        result=calculate_loser_outcomes(data)
        self.assertAlmostEqual(result[0]["fwd_return_pct"],1)
        self.assertFalse(result[0]["stop_hit"])
    def test_horizons_excess_mae_mfe_stop(self):
        data=fixture();data["stop"]=99
        result=calculate_loser_outcomes(data)
        self.assertEqual([row["horizon_days"] for row in result],[1,5,10,20])
        self.assertAlmostEqual(result[0]["fwd_excess_vs_benchmark_pct"],.8)
        self.assertAlmostEqual(result[0]["mae_pct"],-2)
        self.assertAlmostEqual(result[0]["mfe_pct"],2)
        self.assertTrue(result[0]["stop_hit"])
    def test_missing_benchmark(self):
        data=fixture();data["benchmark_candles"]=[]
        self.assertIsNone(calculate_loser_outcomes(data)[0]["fwd_excess_vs_benchmark_pct"])
    def test_incomplete_horizon(self):
        data=fixture();data["stock_candles"]=data["stock_candles"][:4]
        self.assertEqual([row["horizon_days"] for row in calculate_loser_outcomes(data)],[1])
if __name__=="__main__":unittest.main()

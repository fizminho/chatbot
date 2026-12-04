# Daily Losers shadow assessment composition

This module composes the already-tested drop-cause, trend/stabilisation and structural bracket calculations into the deterministic shadow assessment used by the Daily Losers endpoint.

- Benchmark-relative metrics are computed only from date-aligned benchmark candles. Missing benchmark data never implies a market-wide decline or positive relative strength.
- Structural resistance candidates come from Bracket v2. US levels are withheld when Yahoo exchange identity is missing or OTC; Bursa uses the existing documented tick schedule.
- Regime confirmation remains UNKNOWN until the same raw regime is seen on two consecutive closes. The current raw candidate is reported separately; it is not silently promoted to confirmed.
- Market-wide relative strength uses an initial research threshold of no worse than -10 percentage points of 60-session excess return. This is an uncalibrated threshold and must be evaluated before it influences any authoritative verdict.
- High-volatility and confirmed TREND_DOWN contexts apply the existing 0.5 sizing factor; capitulation also applies 0.5.
- Missing recent-news evidence blocks cause-specific gap, drift and capitulation candidates. News integration supplies the evidence later.
- The output is a shadow field only. It cannot place orders or alter the legacy v1 verdict. The endpoint writes hard-filter-passing evidence to the separate D1 journal and ten-weekday watchlist.

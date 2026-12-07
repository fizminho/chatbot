# Daily Losers assessment composition

This module composes the already-tested drop-cause, trend/stabilisation and structural bracket calculations into the deterministic Daily Losers v2 assessment used by the Daily Losers endpoint.

- Benchmark-relative metrics are computed only from date-aligned benchmark candles. Missing benchmark data never implies a market-wide decline or positive relative strength.
- Structural resistance candidates come from Bracket v2. US levels are withheld when Yahoo exchange identity is missing or OTC; Bursa uses the existing documented tick schedule.
- Regime confirmation requires the same raw regime evidence on two consecutive observed closes. The current raw candidate and its evidence are journaled separately; the next observed close reads that evidence before confirming.
- Market-wide relative strength uses an initial research threshold of no worse than -10 percentage points of 60-session excess return. This is an uncalibrated threshold and must be evaluated before it influences any authoritative verdict.
- High-volatility and confirmed TREND_DOWN contexts apply the existing 0.5 sizing factor; capitulation also applies 0.5.
- Missing recent-news evidence blocks cause-specific gap, drift and capitulation candidates. The endpoint uses a bounded Google/Bing RSS overlay for up to ten eligible names per market, with one provider attempt per ticker and no Yahoo RSS fallback.
- The output is the authoritative Daily Losers v2 research label. It cannot place orders; v1 sizing is shown for reference. The endpoint writes hard-filter-passing evidence to the separate D1 journal and ten-weekday watchlist.

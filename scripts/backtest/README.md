# Offline decision backtest

This tool is intentionally outside the Cloudflare Worker bundle and does not run in CI with network access. It uses Node.js 22 and the repository's actual TypeScript calculation modules, loaded locally through the installed TypeScript compiler.

## Prepare the universe

Copy `scripts/backtest/universe.example.json` to `data/backtest/universe.json`. Freeze the 30–60 symbols and selection date before the experiment. The sample is a present-day liquid-name list, not historical index constituents, so survivorship bias remains. Eight years are requested to include 2020 and 2022 stress regimes; the runner also reports these years separately as diagnostic slices that overlap calibration A.

Each instrument declares Yahoo symbol, market, currency, asset type, benchmark, strategy and lot size. The downloader adds SPY, ^KLSE and MYR=X.

## Download and run

```sh
npm install
mkdir -p data/backtest
cp scripts/backtest/universe.example.json data/backtest/universe.json
node scripts/backtest/run.mjs --download --years 8
node scripts/backtest/run.mjs --input data/backtest/dataset.json
```

Download is explicit and local. CI never fetches market data. Raw data and generated reports are git-ignored. Yahoo Finance is unofficial and may throttle requests. The downloader excludes each exchange's current local date so an in-progress daily candle is never included. For supplied datasets, set `completedBarsOnly: true` only after removing all incomplete sessions.

## Dataset schema

```json
{
  "schemaVersion": 1,
  "completedBarsOnly": true,
  "source": "Yahoo Finance chart API",
  "generatedAt": "2026-12-05T00:00:00.000Z",
  "universe": [
    { "symbol": "AAPL", "market": "US", "currency": "USD", "assetType": "equity", "benchmark": "SPY", "lotSize": 1 }
  ],
  "series": {
    "AAPL": [{ "date": "2022-01-03", "timestamp": 1641168000, "open": 182, "high": 183, "low": 180, "close": 182, "volume": 1000000 }],
    "SPY": [],
    "^KLSE": [],
    "MYR=X": []
  },
  "newsEvidence": [
    { "symbol": "AAPL", "date": "2022-01-03", "negativeMaterialNews": false, "source": "dated evidence reference" }
  ]
}
```

The example row is schema illustration only, not a market observation. An absent news row remains unknown. Never infer `negativeMaterialNews: false` from no search results.

## Methodology and assumptions

- All indicator, regime, bracket, feature and decision calculations call production TypeScript functions. Every decision sees candles dated on or before that close; benchmark and FX are latest-on-or-before lookups.
- Close-generated signals execute at the next session open. Slippage is 5 bps plus 10% of the absolute overnight gap, capped at 50 bps. Standing stops use the worse of the stop and a gap-through open. TP1 trims half the position, rounded down to lot.
- V1 uses existing `analyseOpportunity`, bracket and management functions. V2 uses `decidePosition` and two-snapshot hysteresis. A one-lot probe is supplied when flat because production V2 is position-based; this is a research adapter, not a production change.
- Each symbol is an independent native-currency sleeve with equal starting capital. US and Bursa results are reported separately. No cross-currency values are combined.
- V1 volatility class is fixed at `normal` because the historical user-configured `vol_class` is unavailable. The v1 stop is recalculated daily and ratcheted upward; persisted D1 trailing state is not replayed.
- Current Moomoo MY fees are applied to the full history; historical fee schedules are not reconstructed. FX is required for US fee completeness.
- Yahoo adjusted OHLC applies its adjusted-close factor, approximately reflecting splits and distributions. There is no separate dividend ledger.
- The present-day sample universe has survivorship bias. IID bootstrap does not preserve serial or cross-sectional dependence and may understate uncertainty.

## Walk-forward and acceptance

The sample is split chronologically into 60% calibration A, 20% validation B and 20% untouched hold-out. Only A may select one global `rel_strength` feature-weight multiplier from 0.75, 1.0 and 1.25, matching one feature weight from §4.5. All other weights and the 20% max-loss cap remain fixed. If A has fewer than 30 V2 trades, retain 1.0. No tuning occurs on B or hold-out.

Metrics include net expectancy (R), win rate, average win/loss, profit factor, max drawdown, CAGR, MAR, time in market, flips per 20 bars, stop-out regret, defensive follow-through versus unconditional decline frequency, conviction forward returns and sample sizes with 90% bootstrap intervals.

A missing historical news dataset blocks V2 add-candidate qualification. In that case candidate expectancy is not measurable and the recommendation must remain shadow-only.

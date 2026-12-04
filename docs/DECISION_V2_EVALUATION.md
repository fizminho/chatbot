# Decision Engine v2 evaluation

**Status: tooling implemented; empirical evaluation blocked pending a fixed historical dataset. V2 remains shadow-only.**

## Scope and evidence

Phase 5 requires an offline Node 22 backtest in `scripts/backtest/`, long daily history for a fixed universe, production V1/V2 calculation functions, next-bar-open execution, fees/slippage, walk-forward validation and a final untouched hold-out.

The repository does not contain an eight-year historical dataset for a 30–60 name US/Bursa universe, nor point-in-time historical news evidence. No market observations or performance results are fabricated in this report.

## Current blockers

1. **Historical OHLCV:** use a fixed 30–60 symbol universe with at least eight years of daily OHLCV. The local downloader uses Yahoo Finance chart data and stores it under git-ignored `data/backtest/`.
2. **Historical news:** the production decision engine treats missing news as unknown and blocks `ADD_CANDIDATE`. Without dated historical news evidence, V2 candidate expectancy cannot be measured. An empty news search must not be converted to `negativeMaterialNews: false`.
3. **Historical FX and fee context:** USD candidates need date-aligned MYR-per-USD observations for fee completeness. The harness requires `MYR=X` and applies the current Moomoo MY fee profile across the sample; it does not claim historical fee-rate accuracy.
4. **Point-in-time universe:** a current liquid-name list has survivorship bias. Results cannot be presented as unbiased market-wide performance.

## Locked methodology

- Eight-year history includes 2020 and 2022 stress slices. The main sample is split 60% calibration window A, 20% validation window B and 20% untouched hold-out; stress slices overlap A and are diagnostic only.
- The only calibration parameter is one global `rel_strength` feature-weight multiplier selected from 0.75, 1.0 and 1.25 on A. All other §4.5 weights and the 20% max-loss cap remain fixed. If A has fewer than 30 V2 trades, retain 1.0.
- V1 entry trigger uses the existing `analyseOpportunity` `potential_setup` verdict; V1 management and bracket functions provide exit context.
- V2 uses `decidePosition`, hard gates and two-snapshot hysteresis. The research adapter uses a one-lot probe when flat because the production decision engine is position-based.
- Only completed exchange-local daily candles are admitted. Close-generated signals execute at the next session open. Stops and TP1 levels set on a prior close may trigger against the following daily bar. Slippage is 5 bps plus 10% of the absolute overnight gap, capped at 50 bps.
- Per-symbol independent native-currency sleeves; US and Bursa results are reported separately.
- Buy-and-hold and close-above-SMA200 baselines.
- Current Moomoo MY fee profile applied uniformly; adjusted OHLC reflects Yahoo adjusted-close factors; no separate dividend ledger.
- IID bootstrap lower 90% confidence bound is reported; dependence means it is only a diagnostic.

## Results

**Not run.** No verified historical dataset was available in the repository or supplied with the brief. Synthetic fixtures are used only for tests, never as performance evidence.

| Measure | V1 | V2 | Buy & hold | SMA200 |
|---|---:|---:|---:|---:|
| Hold-out return / CAGR | Not measured | Not measured | Not measured | Not measured |
| Net expectancy (R) | Not measured | Not measurable without dated news | N/A | N/A |
| Win rate / profit factor | Not measured | Not measurable without dated news | N/A | N/A |
| Maximum drawdown | Not measured | Not measured | Not measured | Not measured |
| Flip rate per 20 bars | Not measured | Not measured | N/A | N/A |

## Acceptance decision

**Stay shadow. No switch-over recommendation.** Hold-out criteria cannot be evaluated without actual historical data and dated news evidence. In particular, positive V2 net-R expectancy and the bootstrap lower bound have not been demonstrated. This is an evidence gap, not a negative backtest result.

The next run must retain the immutable dataset SHA-256, universe and selection date, source/fetch timestamp, sample counts, calibration choices, B and hold-out metrics, bootstrap seed/iterations and limitations. Do not tune against hold-out or the user's own holdings.

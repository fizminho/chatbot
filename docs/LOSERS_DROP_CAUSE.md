# Daily Losers drop-cause research calculation

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


This is the first pure-calculation slice of Daily Losers v2. It is not wired into the live shortlist or verdict response. Existing Daily Losers behaviour remains authoritative until the later shadow-integration change.

## Inputs and outputs

`classifyDropCause(stockCandles, benchmarkCandles)` consumes dated daily OHLCV candles and returns deterministic diagnostics: daily return, opening gap, intraday return, gap share, 20-session drawdown, relative volume, date-aligned 60-return beta, benchmark return, residual return and residual z-score, ATR percentage, benchmark availability, cause label and explanation.

At least 60 stock candles are required. Beta requires at least 40 aligned stock/benchmark return observations. Missing benchmark, beta or usable residual standard deviation never implies that a decline is safe: the calculation falls back to a two-ATR unexplained-decline check and otherwise returns `unclassified`.

## Initial classification hypotheses

| Cause | Initial rule |
|---|---|
| `market_wide` | residual z-score > -1.5 |
| `gap_event` | residual z-score ≤ -2, gap share ≥ 0.7, relative volume ≥ 2 |
| `drift_selloff` | residual z-score ≤ -2, gap share < 0.5, relative volume < 1.5 |
| `capitulation` | residual z-score ≤ -2, relative volume ≥ 3, close in the lower 25% of the day's range |
| `large_unexplained` | benchmark/beta unavailable and daily return ≤ -2 × ATR% |
| `unclassified` | all other cases or insufficient evidence |

These are starting hypotheses from the implementation brief, not calibrated signals. Cause checks are ordered market-wide, gap event, capitulation, then drift selloff.

## Rollout boundary

This calculation is not yet used to recommend or label any candidate. The next integration step must fetch a cached benchmark within the existing Yahoo budget, calculate this output in the server-side analysis path, and retain v1 verdicts as authoritative. No AI ranking, order placement, portfolio mutation or production D1 changes are part of this slice.

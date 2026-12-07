# Phase 2: Indicators v2 and market regime

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


**Status:** Implemented for review. All v2 calculations are additive and shadow-only. The existing v1 signal, bracket, management status, exit plan and action label remain authoritative.

## New indicator snapshot

`src/calc/indicators-v2.ts` adds:

| Metric | Definition | Minimum history |
|---|---|---:|
| ADX(14) | Wilder-smoothed directional movement | 40 bars |
| MACD(12,26,9) | EMA line, signal, histogram and histogram slope | 35 bars |
| SMA20 slope / ATR14 | Linear-regression slope over the last 10 SMA20 values, normalised by ATR | 30 bars |
| Distance to SMA20/SMA60 | Close minus moving average, divided by ATR14 | 20 / 60 bars |
| ATR% percentile | Current ATR14/close rank over the last 120 valid ATR observations | 134 bars |
| Bollinger-width percentile | Current 20-bar width rank over the last 120 width observations | 140 bars |
| Donchian 20/55 | Rolling high, low and close position in the channel | 20 / 55 bars |
| Volume ratio | Latest volume / 20-bar average volume | 20 bars with volume |
| Up/down volume ratio | Up-session volume / down-session volume over 20 bars | 20 bars with volume |
| 52-week high/low | Maximum high and minimum low over the last 252 bars | 252 bars |
| Relative strength 60 | Stock 60-bar return minus its currency benchmark return, aligned on shared exchange-session dates | 61 common sessions |
| Overnight gaps | Median and nearest-rank P95 absolute open-to-previous-close gap over the last 60 bars | 60 bars; at least 40 valid opens |

Missing inputs produce `null`; no synthetic volume, gap or benchmark values are filled in. Optional `open` is added to `Candle` and parsed from Yahoo only when it is a valid value inside that day's high/low range. The Yahoo daily cache key is versioned to v4 so cached candles without `open` cannot silently suppress gap calculations.

## Benchmarks and request budget

- USD holdings use `SPY`.
- MYR holdings use `^KLSE` (FTSE Bursa Malaysia KLCI).
- Each required currency benchmark is fetched once per report and cached for six hours.
- Only a benchmark cache miss consumes one of the 12 Yahoo-symbol request slots. Remaining slots are available for holding refreshes; a cold report with both benchmarks can refresh 10 holdings, while a warm benchmark cache can refresh all 12.
- The existing weekday snapshot cron uses the same report path, so it naturally refreshes expired benchmark caches.
- Benchmark returns are aligned by shared exchange-session date when available, or the latest prior benchmark timestamp for legacy dated candles, not by raw array index. This prevents different market holidays from shifting the comparison window. Benchmark failures or fewer than 61 shared sessions produce `null` relative strength and an unavailable benchmark source/date.

## Regime classification

`src/calc/regime.ts` uses:

- `TREND_UP`: ADX >= 25, positive SMA20 slope/ATR, close above SMA60.
- `TREND_DOWN`: ADX >= 25, negative SMA20 slope/ATR, close below SMA60.
- `RANGE`: ADX < 20 and Bollinger-width percentile <= 40.
- `TRANSITION`: otherwise, when required inputs exist.
- `UNKNOWN`: fewer than 40 bars or missing required inputs.

A regime change requires the same raw classification on two consecutive daily closes. Until then, the previous candidate is held; without a confirmed previous candidate the report shows `UNKNOWN` and the pending candidate. `highVol` is a separate overlay when ATR% percentile >= 80.

## Shadow feature families

`weights.ts` contains the default per-regime weights from the improvement brief. `features.ts` implements the bounded feature mappings for trend MA, trend slope, breakout, regime-conditional RSI, MACD, relative strength, volume confirmation, risk room, reward room and a separately capped news value.

- Correlated features are grouped into families before aggregation.
- Each family's contribution is capped at its total family weight.
- Missing features reduce weight coverage rather than being replaced by zero; volume confirmation is the explicit exception and is neutral (0) when volume is unavailable.
- News is limited to +/-0.15 and is not added to the technical research composite.
- `researchComposite` is an experimental diagnostic, not a probability, recommendation or order signal.

The AI instruction explicitly prohibits v2 fields from changing or overriding v1 outputs.

## Legacy compatibility

- `calculateIndicators` is unchanged in output; a regression test compares its full result with and without optional open prices.
- `computeReport` receives v2 fields additively. A report regression test verifies v1 management, bracket and exit-plan objects remain identical when v2 fields are supplied.
- The existing v1 bracket 52-week-high threshold is deliberately retained for compatibility. V2 separately reports the true 252-bar high and low.
- No database schema, trade, cash, order or journal policy changes are part of this phase.

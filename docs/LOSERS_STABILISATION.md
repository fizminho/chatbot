# Daily Losers trend context and stabilisation

This module adds deterministic, non-authoritative context for the Daily Losers pipeline. It does not change the current verdict or UI.

## Trend context

- `pullback_in_uptrend`: a long-term uptrend condition (close above SMA200 or a non-negative SMA200 slope when 200+ bars are available; otherwise close above SMA60 with non-negative SMA60 slope) and a 20-bar-high drawdown between 0.8 and 2.5 ATR.
- `breakdown`: close below SMA50, negative SMA50 slope, and a new 20-bar low within the last three bars.
- `unknown`: insufficient or invalid evidence. Unknown is not a neutral or positive signal.

SMA slopes use a 10-point least-squares slope of the rolling average. ATR uses the last 14 true ranges.

## Stabilisation checklist

The function returns four transparent booleans:

1. Higher low: today's low is above the lowest low of the prior three bars, or today's close is above the prior bar's high.
2. Volume contraction after spike: today's volume is below 80% of the prior 20-bar average, after at least one 2x relative-volume bar in the prior five sessions.
3. RSI turned up: RSI(14) was at or below 35 during the last five bars and today's RSI is above yesterday's.
4. Reclaim: today's close is above SMA5 and above the supplied capitulation-candle midpoint.

Two signals are required generally; drift selloffs require three. These counts are a transparent checklist, not independent probabilities or calibrated confidence.

## Safety boundary

This function does not create a candidate or upgrade a verdict. The caller must still apply hard liquidity, instrument, freshness and data-skew gates, drop-cause-specific waiting rules, news restrictions and the final losers verdict mapping. Missing or invalid candles return `unknown` and no stabilisation. All logic is deterministic and mirrored by the Python reference implementation.

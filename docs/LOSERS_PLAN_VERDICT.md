# Daily Losers structure plan and verdict

This pure calculation is the Daily Losers v2 research layer. It never changes the existing opportunity verdict and never creates or routes an order.

## Rules implemented

- Mandatory hard-filter failure maps to `blocked_liquidity`; missing/unknown candle or trend inputs map to `insufficient_data`.
- A confirmed breakdown maps to `avoid_falling_knife`. Material negative news maps to `avoid_news_driven`. Missing recent-news evidence for gap, drift or capitulation causes maps to `watch_only`; it is never treated as a clean news check.
- Gap events wait at least three sessions, or five when flagged as earnings-related. A market-wide decline needs a pullback-in-uptrend context and a positive relative-strength gate. Drift selloffs need an uptrend and at least three stabilisation signals. Capitulation needs a confirming close above the prior session high.
- The structural stop is below the supplied capitulation low by 0.25 ATR plus the supplied non-negative gap buffer. The stop must be below the latest close and no more than three ATR from the trigger.
- Trigger is the higher of the prior session high and SMA5, rounded up to the documented exchange tick. Confirmation also requires volume at least 1.0× the preceding 20-session average.
- The nearest supplied structural resistance must provide at least 2R from the trigger. Otherwise the result remains `watch_only`. Confirmed `TREND_DOWN`, high volatility, or capitulation applies a 0.5 size factor.
- The result is `watch_trigger_pending` until the close and volume trigger is confirmed; only then can it become `candidate_stabilising`. Capitulation, high volatility and confirmed `TREND_DOWN` are marked for half-size (0.5 factor). Missing gap-buffer evidence is not treated as zero. Structural stop distance over three ATR remains `watch_only` because the new verdict vocabulary does not add an `avoid_adding_risk` state.

## Integration contract

The caller must source the capitulation candle/low and gap buffer from dated candles, derive relative strength using the selected benchmark, supply structural resistance candidates from the v2 structure engine, and pass material-news status only from the deterministic news assessment. Missing evidence must not be replaced with a favourable default. Initial thresholds are hypotheses, not calibrated performance claims.

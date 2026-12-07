# Historical signal outcome research

The Historical Simulator now includes a separate point-in-time technical research section.

## What it compares

- **Legacy technical signal:** the existing indicator label (`Positive`, `Neutral`, `Negative`). This is not the full `decision_v1` action.
- **V2 research score:** the production V2 technical feature score grouped into positive (>= 0.25), mixed (-0.25 to 0.25), and negative (<= -0.25). This is not the full `decidePosition` / `decision_v2.0` action.

Each date is recalculated using only the candle prefix ending on that date. Forward returns, maximum adverse excursion and maximum favourable excursion use only the next 5, 20 or 60 available daily candles.

## Sample handling

Average metrics are withheld until a bucket has at least 30 completed observations. Sample counts remain visible below that threshold.

Daily rolling forward windows overlap. Their sample counts are therefore not independent observations and must not be treated as an effective sample size or as proof of statistical significance.

## Explicit limitations

This is a price-only technical research replay. It does not reconstruct historical portfolio NAV, position quantities, concentration, stop exposure, historical trailing state, historical fees, fundamentals, news, event dates or historical FX. Relative strength is unavailable because a historical benchmark series is not supplied. Missing features reduce score coverage.

The output is descriptive research, not a probability, trade instruction, full V1/V2 policy comparison or activation criterion. Decision Engine v2 is unconditional. `LOSERS_AUTO_VOLATILITY` and `LOSERS_PIPELINE_V2` remain on/off kill switches. Full live observation remains required before any evidence-based claim.

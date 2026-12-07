# Multi-ticker historical signal research

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


## Usage

The Historical Simulator includes a separate multi-ticker research form for US and Bursa symbols. Submit 1 to 8 unique symbols and a date range. Bursa numeric symbols receive the Yahoo `.KL` suffix automatically; explicit `.KL` symbols are also accepted.

The endpoint fetches Yahoo daily history in batches of at most four symbols and replays one point-in-time sample every five trading sessions per ticker. This reduces Worker CPU usage compared with daily replay while still producing a broader cross-sectional research set. The existing Yahoo one-year history limit applies.

## Pooled results

The service pools raw sums and counts by legacy technical indicator label and V2 technical research-score bucket. It calculates pooled averages from the combined sums, never from an average of ticker averages. It shows per-ticker history coverage and failed symbols separately.

Average return, MAE and MFE are withheld until the pooled bucket reaches 30 completed ticker-date observations for the specific horizon (5, 20 or 60 future trading sessions).

Each bucket and horizon also reports completed and pending observations, the number of distinct tickers and calendar dates represented by completed observations, and raw sums of forward return, MAE and MFE percentages. Raw sums are diagnostic totals only, not portfolio returns or an investable basket result. Pending observations are sampled signal dates that do not yet have enough later candles to complete that horizon. These diagnostics do not relax the 30-observation average gate.

## Important limitations

- Legacy labels are technical indicator labels, not full `decision_v1` actions.
- V2 buckets use the technical feature score, not the full `decision_v2.0` action or portfolio decision.
- Each sample uses candles available on or before its as-of date. Forward outcomes use only later candles.
- Five-session sampling is not a complete daily replay. Five-session forward windows are sampled at roughly five-session intervals; 20- and 60-session windows overlap.
- Ticker observations are correlated, and longer forward windows overlap. Pooled counts are not independent observations, statistical significance, or evidence of predictive performance.
- No historical fundamentals, news, event calendar, portfolio holdings, exposure, quantity, stop/trailing state, fees, dividends or historical FX are reconstructed.
- Yahoo history is limited to the available one-year daily series. The date range must overlap available candles, and outcomes need sufficient later bars.

This is descriptive technical research only. It is not a full historical V1/V2 policy comparison, a probability, a trade instruction or an activation criterion. Keep `DECISION_ENGINE_V2`, `LOSERS_AUTO_VOLATILITY` and `LOSERS_PIPELINE_V2` in shadow mode until the original live Phase 5 criteria are met.

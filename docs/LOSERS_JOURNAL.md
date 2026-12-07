# Daily Losers journal, watchlist and outcome foundation

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


Migration `0013_loser_journal.sql` adds three independent tables:

- `loser_candidate_journal`: idempotent daily rows keyed by market, ticker, date and policy version. The `in_pool=1` field records the provider-ranked decliner baseline. Store only market features and verdict evidence, never portfolio JSON.
- `loser_watchlist`: trigger and expiry metadata. Watchlist expiry is ten weekdays after the add date; this is a weekday approximation and does not model Bursa/US exchange holidays.
- `loser_outcome`: forward 1/5/10/20 trading-bar measurements, including excess return, MAE, MFE and stop hit.

The pure outcome calculation filters strictly to dates after the decision date. It never counts the decision-day candle as a forward outcome. Benchmark excess is withheld unless the benchmark has both the decision-date close and matching horizon-end close. Incomplete horizons are not fabricated.

The persistence helpers use idempotent upserts. The migration is included in the existing Wrangler D1 migration sequence and is applied by the normal Workers Builds deployment command; after deployment, the authenticated /api/diagnostics endpoint reports all three tables and their required columns. With LOSERS_PIPELINE_V2=shadow, the endpoint journals hard-filter-passing shortlisted decliners and additional provider-ranked decliners whose valid Yahoo history is already cached. The baseline pass makes no extra Yahoo requests and is capped at the first 80 non-shortlisted provider-ranked names per market, in addition to up to 20 shortlisted names. It also upserts trigger-pending rows and returns the active ten-weekday watchlist. The 09:30 UTC weekday research cron re-evaluates up to six active watchlist names and backfills available 1/5/10/20-session outcomes, sharing a strict 12-symbol Yahoo budget across at most two benchmarks and ten ticker histories. Each journal row also stores the raw regime evidence used to confirm the same regime on the next observed close. Historical hold-out evaluation remains pending; preserve the v1 verdict as authoritative until evaluation is complete.


The shared basket planner uses the server report for complete combined MYR NAV, native cash wallets, current stop exposure and a fresh FX quote. It reads only current-session `candidate_stabilising` journal rows selected by the client, applies native-currency cash and combined-MYR constraints, and never accepts client-supplied prices, stops or portfolio values. Missing/stale portfolio valuation or FX withholds the plan. The endpoint is read-only; no orders or portfolio records are created.

The live evaluation endpoint groups 5/10/20-session outcomes by market, verdict and drop cause. It withholds all performance metrics for buckets with fewer than 30 benchmark-complete outcomes and compares mature buckets with the full `in_pool` provider-decliner baseline. It is not an offline backtest and does not establish a trading edge.

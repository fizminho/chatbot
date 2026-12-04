# Daily Losers journal, watchlist and outcome foundation

Migration `0013_loser_journal.sql` adds three independent tables:

- `loser_candidate_journal`: idempotent daily rows keyed by market, ticker, date and policy version. The `in_pool=1` field records the provider-ranked decliner baseline. Store only market features and verdict evidence, never portfolio JSON.
- `loser_watchlist`: trigger and expiry metadata. Watchlist expiry is ten weekdays after the add date; this is a weekday approximation and does not model Bursa/US exchange holidays.
- `loser_outcome`: forward 1/5/10/20 trading-bar measurements, including excess return, MAE, MFE and stop hit.

The pure outcome calculation filters strictly to dates after the decision date. It never counts the decision-day candle as a forward outcome. Benchmark excess is withheld unless the benchmark has both the decision-date close and matching horizon-end close. Incomplete horizons are not fabricated.

The persistence helpers use idempotent upserts. The migration is included in the existing Wrangler D1 migration sequence and is applied by the normal Workers Builds deployment command; after deployment, the authenticated /api/diagnostics endpoint reports all three tables and their required columns. With LOSERS_PIPELINE_V2=shadow, the endpoint journals hard-filter-passing shortlisted decliners and additional provider-ranked decliners whose valid Yahoo history is already cached. The baseline pass makes no extra Yahoo requests and is capped at the first 80 non-shortlisted provider-ranked names per market, in addition to up to 20 shortlisted names. It also upserts trigger-pending rows and returns the active ten-weekday watchlist. Daily watchlist re-evaluation and scheduled forward-outcome backfill remain pending; preserve the v1 verdict as authoritative until evaluation is complete.

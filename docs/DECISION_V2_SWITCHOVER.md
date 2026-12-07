# Decision Engine v2 — single authoritative contract

**Status:** Decision Engine v2 is the only decision system. The former `DECISION_ENGINE_V2` rollout flag (`off` / `shadow` / `on`) has been removed; there is no shadow mode.

## Contract

- V2 is calculated for every eligible position and written to the `decision_v2.0` rows of `decision_journal` (idempotent upserts).
- The V2 action is mapped into `management.actionLabel` for eligible positions.
- Defensive V1 labels remain in force for stop-breached, stop-watch, review-risk, IPO/limited-history and insufficient-data states. A missing V2 decision falls back to V1.
- Stops, brackets, trailing stops, sizing and exit quantities are unchanged. They still use the v1 calculations.
- `decision_v1` rows remain in the journal for comparison.
- API, cron and health responses report `policyVersion: "decision_v2.0"` instead of a mode flag.

## Rollback

There is no runtime switch. To revert behaviour, revert the release commit that introduced this change (or redeploy the previous version). No D1 migration is required, because the journal schema is unchanged.

## Release gate and evidence

The evidence gate in `docs/DECISION_V2_NOTES.md` still applies. The December 5, 2026 journal snapshot has 12 rows across four tickers, six paired decisions, zero resolved 5/20/60-bar outcomes and only two observed transitions per policy. Its lower V2 flip rate is an early descriptive observation, not sufficient evidence of improved returns, and no predictive edge is claimed. Continue collecting journal evidence over the required multi-week period. Thresholds and weights are documented starting defaults, not backtested or calibrated values.

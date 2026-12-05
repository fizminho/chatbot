# Phase 4: Decision Engine v2 (shadow)

**Status:** Implemented on the feature branch behind `DECISION_ENGINE_V2=shadow`; set the flag to `off` to disable calculation and v2 journal writes. V1 remains authoritative until several weeks of shadow journal comparison satisfy the v2 brief's live-validation criteria.

## Scope

This phase adds a deterministic, side-effect-free decision layer using the existing Phase 2 regime and feature-family calculations and Phase 3 structural brackets. Decision-specific risk-room and reward-room features are recomputed from v2 structural stop/target levels; the existing Phase 2 report fields remain unchanged. It does not replace existing management labels, stops, exit plans, sizing or API fields.

## Pipeline

1. Validate position and dated market inputs.
2. Evaluate hard gates before interpreting the score: invalid data, stop breach, stale/unknown data, limited history, combined concentration and aggregate stop exposure.
3. Apply the confirmed market regime and the already family-capped Phase 2 feature composite.
4. Calculate a bounded score, feature coverage, family agreement and a conviction bucket.
5. Map the result to the v2 action vocabulary and apply the two-snapshot hysteresis rules.
6. Map v2 actions to both legacy management labels and the legacy news-overlay vocabulary, then explain the strongest drivers, counter-evidence, invalidation level and review triggers.
7. Persist one `decision_v2.0` journal row per ticker and dated candle and build the ranked top-five attention queue.

## Safety and rollout

- `DECISION_ENGINE_V2=shadow` is the explicit rollout flag (Wrangler default is `shadow`); any value other than `shadow` disables v2 calculation and journal writes.
- `decision_v2.0` rows are separate from `decision_v1`; upserts preserve one row per ticker/date/policy.
- The decision score is a deterministic research score in [-1, +1], **not a probability of profit**.
- Hard gates take precedence over score and cannot be overridden by the AI layer.
- Gate-driven defensive escalation is immediate and cannot weaken an already more-defensive action. Score-driven defensive escalation requires two snapshots at or below -0.25, or one at or below -0.45. De-escalation requires two clean snapshots, with no active gate in either snapshot, at the prior action entry threshold plus a 0.10 recovery buffer (TRIM_REVIEW: -0.15; REDUCE_RISK: -0.35; EXIT_REVIEW: -0.60).
- `ADD_CANDIDATE` is a research label, not a buy instruction. It requires structural reward/risk, fee-adjusted break-even context, pullback/breakout quality, relative strength, stop distance, a positive sizing-derived additional quantity, projected combined weight ≤ 25%, projected aggregate stop exposure ≤ 5% and two consecutive qualifying snapshots.
- The report currently has no deterministic news classifier wired into the portfolio calculation. Missing news is therefore explicitly flagged and blocks `ADD_CANDIDATE`; it is never treated as a clean news check.
- Event dates are manual instrument configuration. The current trading-session window counts weekdays and is an approximation, not an exchange-holiday calendar.
- Aggregate stop exposure uses current price-to-effective-stop distance in combined MYR, aligned with the existing sizing engine (not cost-basis P/L at stop). Every non-MMF holding must have fresh data and a valid stop; missing combined MYR NAV or stop-exposure data withholds portfolio-wide qualification and blocks add-candidate assessment.
- Strategy tags currently protect value/income holdings from trend-only EXIT_REVIEW; feature weights remain regime-based. Thesis-specific weights are deferred until there is a defined calibration set rather than inventing unvalidated coefficients.
- The attention queue is an ordering aid, not an expected-return ranking.
- Existing v1 management, action labels, bracket calculations and sizing remain unchanged.
- The top-five attention queue is summarized before the main report. Full Decision v2 detail is collapsed by default. The chat renderer creates `<details>` and `<summary>` nodes and assigns summary/body text through text nodes; it does not inject HTML.

## Journal

The existing `decision_journal` table stores `decision_v2.0` with score, conviction, coverage, regime, close, shadow stop/targets, feature-family evidence, entry-quality qualification and gate reasons. The previous two v2 snapshots are read before writing the current dated row, so repeated same-day reports do not count as separate confirmations.

## Validation

- Vitest covers gate precedence, coverage/conviction, missing FX/news, event windows, value/income thesis handling, hysteresis and attention-queue ranking.
- Python standard-library reference tests independently cover conviction and hysteresis transitions.
- Phase 0 report goldens and all existing v1 paths remain in place.
- Both GitHub Actions workflows must pass before merge.

## Not yet in scope

- Daily Losers pipeline overhaul was delivered separately in Phase 4b; see `docs/DAILY_LOSERS.md`.
- Historical outcome backfill and decision-quality report (Phase 5 / journal outcome work).
- Live journal comparison over several weeks. Thresholds and weights are documented defaults, not backtested values; v2 remains shadow-only until the comparison supports a change.
- News classification and AI prompt changes (Phase 9).

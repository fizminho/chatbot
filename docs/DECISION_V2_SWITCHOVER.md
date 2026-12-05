# Decision Engine v2 switch-over implementation

**Implementation status: mode wiring and tests added; production remains in shadow.**

## Mode contract

- `off`: do not calculate V2; V1 remains the only management action.
- `shadow`: calculate and journal V2; V1 remains the user-facing management action.
- `on`: calculate and journal both versions, then map the V2 action into the existing `management.actionLabel` contract for eligible positions.

The `on` mode preserves the existing V1 defensive label for stop-breached, stop-watch, review-risk, IPO/limited-history and insufficient-data states. A missing V2 decision falls back to V1. Existing stops, brackets, trailing stops, sizing and exit quantities are not changed by the switch-over; the Phase 6 brief only authorises the V2 action/overlay mapping.

## Rollback

Set `DECISION_ENGINE_V2=shadow` to immediately restore V1 as the user-facing action while continuing V2 measurement, or `off` to disable V2 calculation. No D1 migration is required.

## Release gate

Do not set production to `on` until the Phase 5 review passes. The December 5, 2026 journal snapshot has 12 rows across four tickers, six paired decisions, zero resolved 5/20/60-bar outcomes and only two observed transitions per policy. Its lower V2 flip rate is an early descriptive observation, not sufficient evidence for switch-over. Continue shadow collection for the required multi-week period and document the Section 10.3 decision before activation.

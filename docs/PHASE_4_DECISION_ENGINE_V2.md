# Phase 4: Unified Decision Engine v2 (Shadow)

## Status

Implemented as a shadow-only, deterministic layer. It does not replace or mutate the v1 signal, bracket, trailing stop, management status, exit plan, sizing result or action label. The production switch-over remains reserved for the controlled switch-over phase.

The Worker flag is `DECISION_ENGINE_V2=shadow`. Any value other than `shadow` leaves this engine and its journal writes disabled.

## Decision inputs

The engine combines the already-computed report context:

- Indicators v2, confirmed market regime and regime candidate
- Regime-adjusted feature families and thesis-adjusted weights
- Bracket v2 structural stop, targets, reward/risk and fee-adjusted breakeven
- Trailing v2 effective stop
- Data freshness and available daily-bar count
- Combined MYR concentration and stop exposure
- Existing read-only position sizing limits
- Configured next event date
- Optional material-negative news overlay from the existing chat news workflow

No additional quote, benchmark or news request is made by the decision engine. Dashboard and cron decisions do not fetch news; the chat path reuses its existing news retrieval.

## Score and conviction

The regime baseline weights come from `src/calc/weights.ts`. A small thesis multiplier adjusts the baseline for trend, pullback, value or income strategy, then normalises the technical weights. The optional news feature has a 0.05 weight and remains missing when no numeric deterministic news feature is supplied.

`score = sum(weight × feature) / sum(available weights)`

Coverage is available feature weight divided by total configured weight. Family agreement is measured after grouping correlated features. Conviction is:

`abs(score) × coverage × agreementFactor`

Conviction is an evidence-strength label, not a probability. High requires value >= 0.70 and coverage >= 0.75; medium requires value >= 0.45 and coverage >= 0.60; otherwise low. Missing coverage, high volatility, an event within three estimated trading days or material negative news caps conviction at low.

## Gate priority

All active gates are recorded. The first applicable gate determines the candidate action:

1. G1 invalid/insufficient data -> WAIT_DATA
2. G2 latest close at/below the existing v1 or v2 stop -> REDUCE_RISK
3. G3 stale/unknown market data -> WAIT
4. G4 fewer than 60 bars or provisional analysis mode -> WAIT
5. G6 combined stop exposure above 5% NAV -> REDUCE_RISK for the two largest contributors, otherwise HOLD_NO_ADD
6. G5 combined position weight above 25% NAV -> HOLD_NO_ADD and a trim review trigger
7. G7 configured event within three estimated trading days -> HOLD_NO_ADD
8. G-news material negative evidence -> TRIM_REVIEW

G6 is evaluated before G5 because an aggregate stop-exposure breach is a more urgent risk control than concentration alone. News never overrides G1-G7. Positive or keyword-only headlines cannot create an add action or upgrade the score.

The event window counts weekdays; exchange holidays are not excluded because no complete cross-market event calendar is available. It is therefore a conservative estimate, not an exact trading-calendar calculation.

## ADD_CANDIDATE requirements

All conditions must pass:

- Confirmed TREND_UP, or RANGE with price near Donchian20 support and a stabilisation signal
- Score >= 0.45 and coverage >= 0.70
- A structural or measured-move target with reward/risk >= 2.0 and an available net breakeven estimate below 50%
- Price within 1 ATR of SMA20, or a confirmed 20-bar breakout with volume ratio >= 1.2
- Not extended more than 2.5 ATR from SMA20
- Stop distance > 0 and <= 3 ATR
- Relative strength >= 0
- Existing sizing calculation supports additional quantity
- Projected combined weight <= 25% and projected aggregate stop exposure <= 5% NAV
- At least 60 bars, fresh market data, no event gate and no material negative news

The projected allocation uses the existing read-only maximum-allowed quantity as a sizing ceiling. It does not propose an order quantity.

## Hysteresis

- G1-G7 escalation is immediate.
- Material negative news can immediately raise TRIM_REVIEW when no higher-priority gate is active.
- Score-based TRIM_REVIEW requires two consecutive daily snapshots at or below -0.25.
- A score <= -0.45 can escalate immediately to REDUCE_RISK; <= -0.65 maps to EXIT_REVIEW.
- ADD_CANDIDATE requires two consecutive snapshots with score >= 0.45, coverage >= 0.70 and no active gates.
- De-escalation from a defensive action requires two consecutive snapshots above that action's threshold plus a 0.10 recovery buffer, with coverage >= 0.70 and no active gates.
- Snapshot consecutiveness uses weekday dates; missing market sessions or exchange holidays may conservatively delay a transition.

## Journal and action queue

When enabled, the engine reads the two most recent earlier `decision_v2.0` rows for each ticker, excluding the current date. It upserts one row per ticker/date/policy into the existing `decision_journal` table. The unique key makes reruns idempotent. The row stores action, legacy action, news decision, score, conviction, coverage, regime, close, stop/targets/ATR, feature evidence and gates.

The portfolio action queue ranks stop breaches, stale data, largest stop-risk contributors, decision escalations, TP status, concentration and review triggers. It is capped at five items and is displayed in the report, chat fallback and daily cron summary.

The dashboard shows a collapsed Decision v2 (shadow) panel with score, conviction, coverage, regime, gates, drivers, counter-evidence, invalidation and review triggers. A v1-v2 action comparison is included only outside production.

## Safety boundary

- Read-only advisory only; no broker or trade execution.
- Existing v1 outputs remain authoritative.
- Decision v2 never changes the v1 action label, bracket, management status or sizing.
- No new D1 migration is required; the existing decision journal schema already supports policy-versioned rows.
- No paid AI or additional external market-data calls are introduced.
- Passing tests is not permission to switch the engine on. Activation remains a later controlled-switch-over decision.

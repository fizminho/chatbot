# V3 persistent decision monitoring

This implementation extends the existing weekday portfolio snapshot and Decision Engine journal. It does not add intraday polling, a paid notification service, or a separate alert platform.

## State model

Each review trigger is stored as an episode identified by ticker and a normalized trigger condition. The record retains its first-seen time, latest evaluation, last state transition, optional level, and the decision-journal row that produced it.

- `triggered`: newly observed condition.
- `still_active`: condition remains present on a later fresh evaluation.
- `resolved`: a fresh dated observation no longer contains the condition, or the position is closed.
- `unable_to_evaluate`: the position is stale, undated, missing, or otherwise cannot be safely re-evaluated. This state does not clear the warning.
- `expired`: an absent position has remained unevaluable beyond the 30-day retention window.

A repeated condition updates the active episode rather than creating duplicate alerts. Once resolved or expired, a later recurrence creates a new episode. The partial unique index guarantees at most one active episode for each ticker/condition.

## Evaluation and budget

The trigger evaluator consumes the already-computed report in the existing weekday portfolio cron. The pure trigger identity and state-reconciliation rules have matching TypeScript/Vitest and Python/unittest references. It makes no Yahoo requests and does not increase the 12-symbol refresh budget. It uses the existing DecisionV2 review triggers and links them to the corresponding `decision_v2.0` journal identifier.

The `GET /api/decision-triggers` endpoint returns active and recent resolved/expired records. `POST /api/decision-triggers/ack` marks active records as seen. The UI can use unseen active records for its “Triggered since you last looked” section.

## Safety

A stale or missing observation never resolves an active trigger. Only a fresh dated Yahoo/cache observation, or an explicitly closed position, can resolve it. Trigger conditions and levels are copied from deterministic DecisionV2 output; the LLM does not create or modify triggers.

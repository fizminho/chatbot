# Decision Engine outcome diagnostics

The read-only endpoint `GET /api/decision-outcomes/evaluation` exposes the aggregate forward-outcome journal status for operational validation.

## Access and safety

- The endpoint uses the same Cloudflare Access authentication check as the portfolio APIs.
- It returns aggregate counts and metrics only; it does not expose tickers, journal IDs, holdings, or user data.
- It performs read-only D1 queries and makes no market-data requests.
- It does not change decisions, scores, portfolio state, trade actions, or shadow flags.

## Response

The response always includes 5-, 20-, and 60-trading-bar horizons:
- `sampleCount`: completed outcome rows recorded for the horizon
- `latestDecisionDate`: newest decision journal date represented
- `latestResolvedAt`: latest outcome resolution timestamp
- `avgForwardReturnPct`, `avgMaePct`, `avgMfePct`: descriptive averages
- `stopHitRatePct`, `tp1HitRatePct`, `tp2HitRatePct`: touch rates among rows with a non-null observation for that level

A horizon with no completed rows is returned with `sampleCount: 0` and null metrics. A horizon is recorded only when all future trading bars exist. The endpoint does not infer maturity from calendar days.

## Manual production check

After the scheduled weekday portfolio snapshot (08:30 Malaysia time), open:

`https://sembang.binalah.com/api/decision-outcomes/evaluation`

The browser must already have a valid Cloudflare Access session. Check that:
1. `status` is `available` and `mode` remains `shadow`.
2. Counts are non-zero once eligible journal rows have enough future bars and cached market history.
3. 5-, 20-, and 60-bar counts can differ; longer horizons naturally need more future sessions.
4. `latestResolvedAt` advances after successful scheduled runs.

A zero count is not automatically a failure: recent journal rows may not yet have a complete horizon, or cached Yahoo history may not cover the required dates. Use Worker logs for the detailed backfill summary (`tickersSelected`, `tickersLoaded`, `journalRowsProcessed`, `outcomeRowsUpserted`, `tickersDeferred`, `rowsDeferred`).

All figures are retrospective measurements, not evidence that the Decision Engine is predictive or ready for live execution. Keep the existing shadow flags unchanged while collecting observations.


## Run the backfill immediately

The protected endpoint `POST /api/decision-outcomes/backfill` runs the normal deterministic portfolio report refresh first, then invokes the same bounded, idempotent outcome backfill used by the weekday cron. It returns the run summary, including tickers selected/loaded, journal rows processed, outcome rows upserted, and deferred work.

Use the existing Cloudflare Access session. This endpoint:
- does not change decisions, scores, holdings, trade actions, or shadow flags;
- does not introduce a separate Yahoo fetch path or exceed the normal report refresh budget;
- may record the same normal report/position-monitoring refresh side effects as a regular report request;
- remains bounded to 12 ticker groups and 50 journal rows per invocation;
- can be called again safely because outcomes are upserted by journal and horizon.

After a successful run, reload `GET /api/decision-outcomes/evaluation` to inspect the aggregate outcome metrics. A completed run can still return zero upserts if no journal rows have a fully available future-bar horizon in the cached daily history.

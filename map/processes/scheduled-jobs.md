---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/product-portfolio/market-data.md
  - ../objects/product-portfolio/computed-report.md
  - ../objects/decision-research/daily-losers-discovery.md
produces:
  - ../objects/decision-research/decision-journal.md
  - ../objects/decision-research/loser-assessment.md
---

# Scheduled monitoring and backfill

Cloudflare Cron Triggers dispatch periodic portfolio snapshots and Daily Losers research/backfill jobs.

## Input
- Working: scheduled controller event, Worker bindings, current D1/KV state and market data.
- Reference: `src/index.ts#L124`, `src/jobs/`, `wrangler.toml#L34`.

## Movement
1. Cloudflare invokes the Worker scheduled handler according to `wrangler.toml` cron expressions.
2. `dispatchScheduled` selects the scheduled handler.
3. Portfolio snapshot job reuses the deterministic report path and persists valid dated observations.
4. Daily Losers job refreshes bounded candidate/research queues and due outcome work.
5. Idempotent keys prevent repeated scheduled events from duplicating the same ticker/date observation.

## Output
- D1 portfolio monitoring snapshots, trailing state, loser research and journal/outcome updates.

## Hits / Does not hit
**Hits**
- Cron expressions, scheduled dispatch, job handlers, Yahoo refresh budget, idempotency, D1/KV bindings and operational observability.

**Does not hit**
- Browser interaction flow except where scheduled data is rendered by existing API reads.

## Check
- Scheduled job tests, `wrangler deploy --dry-run`, and Cloudflare Worker Observability after an operator-approved deployment.

## See
- [Worker entrypoint](../../src/index.ts)
- [Snapshot job](../../src/jobs/portfolio-snapshot.ts)
- [Loser job](../../src/jobs/losers.ts)
- [Cron config](../../wrangler.toml)

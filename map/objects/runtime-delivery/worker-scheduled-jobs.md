---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Worker and scheduled jobs

The Cloudflare Worker is the runtime boundary for HTTP requests and scheduled events; scheduled handlers delegate to domain jobs.

## Why this shape
The Worker entrypoint should remain a thin runtime adapter. Cron timing and bindings are infrastructure contracts, while job logic is testable domain code.

## Shape
- HTTP and scheduled entry: `src/index.ts#L98`, `#L124`
- Daily snapshot job: `src/jobs/portfolio-snapshot.ts#L8`
- Daily Losers backfill: `src/jobs/losers.ts#L15`
- Cron configuration: `wrangler.toml#L34`

## Connected to
- Calls [Computed report](../product-portfolio/computed-report.md), [Daily Losers discovery](../decision-research/daily-losers-discovery.md) and journal/outcome functions.
- Depends on Cloudflare D1, KV, Access and secrets.

## If you change this
**Hits**
- Scheduled dispatch, cron expressions, job idempotency, refresh budgets, bindings, readiness checks and deployment configuration.

**Does not hit**
- Browser rendering unless the API/response or schedule-driven data contract changes.

## Surfaces
- Cloudflare Workers runtime, Cron Triggers, D1, KV, Worker secrets and Observability logs. External operator-owned settings are not represented fully in Git.

## See
- [Worker entrypoint](../../../src/index.ts)
- [Worker configuration](../../../wrangler.toml)
- [Daily snapshot job](../../../src/jobs/portfolio-snapshot.ts)
- [Loser research job](../../../src/jobs/losers.ts)

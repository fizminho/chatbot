---
type: process
status: verified
universe: live
audited_at: 2026-12-10
audited_commit: 713dff346eebb49c055215813c8b0841de52ef66
consumes:
  - ../objects/runtime-delivery/api-routing.md
  - ../objects/runtime-delivery/worker-scheduled-jobs.md
produces:
  - ../objects/runtime-delivery/api-routing.md
---

# HTTP request and API dispatch

Incoming Worker requests pass through the Hono Worker boundary. Explicit route registrations select the existing domain endpoint handlers.

## Input
- Working: incoming `Request`, Worker `Env`, route-specific request body/query.
- Reference: `src/index.ts`, `src/worker-app.ts`, Hono registration modules and shared HTTP/auth modules.

## Movement
1. `src/index.ts` assembles the domain endpoint handler map and creates the Worker app.
2. `src/worker-app.ts` registers assistant, decision, research, portfolio and opportunity routes explicitly.
3. Hono selects the matching route registration; the existing handler in `src/routes/*.ts` performs domain work and returns a `Response`.
4. Unmatched `/api/*` paths return JSON 404. GET/HEAD non-API requests use the secured static-asset fallback; other non-API methods return JSON 405.
5. Scheduled work remains separately dispatched by `dispatchScheduled` from the Worker entrypoint.

## Output
- HTTP `Response` from the selected route or the not-found/static-asset/method-not-allowed fallback.

## Hits / Does not hit

**Hits**
- Route registration/order, auth/middleware, API contracts, browser fetch callers and route tests.

**Does not hit**
- Pure calculation formulas unless the route's inputs or output mapping change.

## Check
- Vitest route/API tests, `npm run build`, and the CI dry-run workflow.

## See
- [Worker HTTP boundary](../../src/worker-app.ts)
- [Worker entrypoint](../../src/index.ts)
- [Assistant Hono registrations](../../src/routes/assistant-hono.ts)
- [Decision Hono registrations](../../src/routes/decision-hono.ts)
- [Research Hono registrations](../../src/routes/research-hono.ts)
- [Portfolio route registrations](../../src/routes/portfolio.ts)
- [Opportunity Hono registrations](../../src/routes/opportunity-hono.ts)

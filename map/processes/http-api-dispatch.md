---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/runtime-delivery/api-routing.md
  - ../objects/runtime-delivery/worker-scheduled-jobs.md
produces:
  - ../objects/runtime-delivery/api-routing.md
---

# HTTP request and API dispatch

Incoming Worker requests pass through the runtime boundary and are dispatched to domain route modules.

## Input
- Working: incoming `Request`, Worker `Env`, route-specific request body/query.
- Reference: `src/index.ts`, `src/routes/api.ts`, shared HTTP and middleware modules.

## Movement
1. `src/index.ts#L98` receives the request and applies the Worker boundary/security flow.
2. API requests reach `dispatchApiRoute` in `src/routes/api.ts#L10`.
3. Dispatch checks research, decision, assistant, opportunity and portfolio route modules in that order.
4. The selected handler performs domain work and returns a `Response`; unmatched paths fall through to the Worker fallback.

## Output
- HTTP `Response` from the selected route or the not-found/static-asset fallback.

## Hits / Does not hit
**Hits**
- Route ordering, auth/middleware, API contracts, browser fetch callers and route tests.

**Does not hit**
- Pure calculation formulas unless the route's inputs or output mapping change.

## Check
- Vitest route/API tests, `npm run build`, and the CI dry-run workflow.

## See
- [API dispatch](../../src/routes/api.ts)
- [Worker entrypoint](../../src/index.ts)

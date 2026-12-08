---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# API routing

The Worker API dispatches requests into domain-specific route modules rather than keeping all endpoint logic in one monolithic handler.

## Why this shape
Domain routing separates request boundaries and authorization from pure calculation modules and shared orchestration.

## Shape
- Worker entrypoint: `src/index.ts#L98`
- API dispatch order: `src/routes/api.ts#L10`
- Domain modules: `src/routes/assistant.ts`, `decision.ts`, `opportunities.ts`, `portfolio.ts`, `research.ts`.

## Connected to
- Routes requests to [Computed report](../product-portfolio/computed-report.md), [Decision Engine](../decision-research/decision-engine.md), [Daily Losers discovery](../decision-research/daily-losers-discovery.md), portfolio mutations and AI advice.
- Security middleware and response helpers wrap route dispatch.
- Does not define business calculations itself.

## If you change this
**Hits**
- Route ordering, request/response contracts, auth middleware, browser fetch callers and route tests.

**Does not hit**
- Pure calculation results unless handler inputs, output mapping or orchestration change.

## Surfaces
- Cloudflare Worker HTTP API, Cloudflare Access, browser modules and Vitest route tests.

## See
- [API dispatch](../../../src/routes/api.ts)
- [Worker entrypoint](../../../src/index.ts)

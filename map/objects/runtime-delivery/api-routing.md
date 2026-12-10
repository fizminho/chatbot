---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-10
audited_commit: 713dff346eebb49c055215813c8b0841de52ef66
---

# API routing

The Worker API uses explicit Hono route registrations to dispatch requests into domain-specific endpoint handlers. Hono owns route selection; existing domain handlers remain authoritative for business logic and response contracts.

## Why this shape

Explicit registrations make route ownership and ordering visible, avoid implicit fallback dispatch chains, and keep HTTP routing separate from domain endpoint implementations.

## Shape
- Worker entrypoint and handler assembly: `src/index.ts`
- Worker HTTP boundary and registration order: `src/worker-app.ts`
- Hono registration modules: `src/routes/assistant-hono.ts`, `decision-hono.ts`, `research-hono.ts`, `portfolio.ts`, `opportunity-hono.ts`
- Domain endpoint implementations: `src/routes/assistant.ts`, `decision.ts`, `opportunities.ts`, `portfolio.ts`, `research.ts`

## Connected to
- Routes requests to [Computed report](../product-portfolio/computed-report.md), [Decision Engine](../decision-research/decision-engine.md), [Daily Losers discovery](../decision-research/daily-losers-discovery.md), portfolio mutations and AI advice.
- Security middleware and response helpers remain in the endpoint handlers and shared HTTP/auth modules.
- Unknown `/api/*` paths return JSON 404; GET/HEAD non-API requests use the static asset fallback; other non-API methods return JSON 405.
- Does not define business calculations itself.

## If you change this

**Hits**
- Route registration/order, request/response contracts, auth middleware, browser fetch callers and route tests.

**Does not hit**
- Pure calculation results unless handler inputs, output mapping or orchestration change.

## Surfaces
- Cloudflare Worker HTTP API, Cloudflare Access, browser modules and Vitest route tests.

## See
- [Worker HTTP boundary](../../../src/worker-app.ts)
- [Worker entrypoint](../../../src/index.ts)
- [Assistant Hono registrations](../../../src/routes/assistant-hono.ts)
- [Decision Hono registrations](../../../src/routes/decision-hono.ts)
- [Research Hono registrations](../../../src/routes/research-hono.ts)
- [Portfolio route registrations](../../../src/routes/portfolio.ts)
- [Opportunity Hono registrations](../../../src/routes/opportunity-hono.ts)

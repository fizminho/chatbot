---
type: object
status: verified
universe: live
area: product-portfolio
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Portfolio state

Portfolio state is the user's holdings, cash, transactions and position metadata, persisted through the Worker and exposed to deterministic report calculations.

## Why this shape
The portfolio is the canonical input state. Calculations should consume a stable snapshot rather than mutate state while explaining it.

## Shape
- Portfolio commands and transaction replay: `src/portfolio.ts#L44`
- Position and cash mutation routes: `src/routes/portfolio.ts#L19`
- D1 schema history: `migrations/*.sql` (migration names are immutable history).

## Connected to
- Feeds [Computed report](computed-report.md), [Accounting and cash](accounting-cash.md), and [Portfolio risk](portfolio-risk.md).
- Mutated through [API routing](../runtime-delivery/api-routing.md).
- Not the same as a report snapshot or the browser's cached view.

## If you change this
**Hits**
- Report inputs, transaction replay, combined valuation, accounting diagnostics, API mutation handlers and their tests.

**Does not hit**
- Yahoo's upstream candle format unless the market-data adapter contract changes.

## Surfaces
- Worker API, D1, browser holdings/activity/performance views, Python and Vitest tests.

## See
- [Portfolio command and replay logic](../../../src/portfolio.ts)
- [Portfolio mutation routes](../../../src/routes/portfolio.ts)

---
type: object
status: verified
universe: live
area: product-portfolio
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Accounting and cash

Accounting and cash comprise transaction/cash ledgers plus alternative FIFO, dividend and per-currency return diagnostics.

## Why this shape
Average-cost reporting remains the primary compatibility view; Accounting V2 is an alternative diagnostic, not a replacement. Historical USD price/FX decomposition is withheld when trade-date rates are missing.

## Shape
- Portfolio command and replay orchestration: `src/portfolio.ts#L44`
- Portfolio transaction and cash routes: `src/routes/portfolio.ts#L19`
- Persistence definitions: `migrations/*.sql`

## Connected to
- Uses [Portfolio state](portfolio-state.md) and current/dated FX data from [Market data](market-data.md).
- Contributes to [Computed report](computed-report.md).
- Distinct from today's display-only combined MYR valuation.

## If you change this
**Hits**
- Transaction import/mutation, fee handling, FIFO reconciliation, dividend ledger, XIRR/TWR diagnostics, FX attribution, migration and accounting tests.

**Does not hit**
- Decision Engine policy unless the report contract or decision inputs change.

## Surfaces
- D1 ledgers, API activity/performance routes, browser accounting panels, TypeScript and Python reference tests.

## See
- [Portfolio calculations and accounting orchestration](../../../src/portfolio.ts)

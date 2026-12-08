---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/product-portfolio/portfolio-state.md
  - ../objects/product-portfolio/market-data.md
produces:
  - ../objects/product-portfolio/computed-report.md
  - ../objects/product-portfolio/portfolio-risk.md
---

# Portfolio report generation

The report path loads portfolio state and market inputs, computes a deterministic read model, and persists eligible monitoring observations at the Worker boundary.

## Input
- Working: holdings, cash balances, transactions, validated market snapshots and optional cached FX.
- Reference: `src/calc/report.ts`, market-data adapters, freshness and portfolio calculation modules.

## Movement
1. A route or scheduled job gathers portfolio state and market snapshots.
2. Yahoo data is read through cache-aware adapters within the 12-symbol refresh budget.
3. `computeReport` in `src/calc/report.ts#L235` calculates position and portfolio summaries.
4. The Worker formats the response and may persist valid dated monitoring/trailing observations.
5. The browser renders the report fields; optional AI commentary is downstream.

## Output
- Deterministic `ComputedReport` response plus eligible D1 monitoring/trailing-state updates.

## Hits / Does not hit
**Hits**
- Report types, portfolio state loading, Yahoo/KV freshness, calculation modules, API serialization, UI consumers and Python reference parity.

**Does not hit**
- AI prose generation unless the report JSON contract changes.

## Check
- Report and portfolio Vitest suites, Python report reference tests, `npm run build`.

## See
- [Report calculation](../../src/calc/report.ts)
- [Portfolio state](../objects/product-portfolio/portfolio-state.md)

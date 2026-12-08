---
type: object
status: verified
universe: live
area: product-portfolio
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Computed report

The deterministic portfolio report is the shared read model assembled by `computeReport` in `src/calc/report.ts`.

## Why this shape
Pure aggregation separates calculation from Worker I/O, market fetching and D1 snapshot persistence. Existing response fields are compatibility contracts for the browser and API clients.

## Shape
- Main orchestration: `src/calc/report.ts#L235`
- Worker boundary: `src/index.ts#L98`
- Portfolio state input: [Portfolio state](portfolio-state.md).

## Connected to
- Consumes holdings, cash, transactions and validated market snapshots.
- Feeds decision evaluation, AI context and browser report panels.
- Not an AI-generated report; AI commentary is optional and downstream.

## If you change this
**Hits**
- Report types/formatting, decision inputs, AI evidence context, browser modules, report tests and Python reference parity.

**Does not hit**
- D1 schema unless a persisted snapshot or stored field is added.

## Surfaces
- Worker request handlers and scheduled snapshot job; browser report, chat and portfolio views; TypeScript and Python tests.

## See
- [Report aggregation](../../../src/calc/report.ts)

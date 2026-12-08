---
type: object
status: verified
universe: live
area: decision-research
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Decision journal and outcomes

The decision journal stores idempotent versioned decision snapshots and later outcome observations for evaluation.

## Why this shape
Separating the pure decision from its journal allows deterministic replay and outcome evaluation without database access inside the calculation.

## Shape
- Journal/outcome operations and backfill: `src/calc/decision/journal.ts#L47`
- Decision orchestration: [Decision Engine](decision-engine.md)
- Persistence migrations: [Persistence and migrations](../runtime-delivery/persistence-migrations.md)

## Connected to
- Written by decision API and scheduled evaluation flows.
- Consumed as prior state for hysteresis and as evidence for shadow/live evaluation.
- Distinct from the portfolio monitoring-history table.

## If you change this
**Hits**
- D1 schema, idempotency keys, outcome horizons, backfill routes/jobs, transition inputs, evaluation summaries and tests.

**Does not hit**
- Core scoring weights unless the journal's stored decision input/output contract changes.

## Surfaces
- D1, Worker decision routes, scheduled jobs, diagnostics and tests.

## See
- [Decision journal implementation](../../../src/calc/decision/journal.ts)

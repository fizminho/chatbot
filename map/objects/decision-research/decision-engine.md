---
type: object
status: verified
universe: live
area: decision-research
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Decision Engine

Decision Engine v2 is the single deterministic decision system under `src/calc/decision/`, producing regime-aware actions, conviction/coverage, explanations and an attention queue.

## Why this shape
Decision policy is centralized as pure calculation, while persistence and API orchestration remain outside the engine. Conviction is not a probability.

## Shape
- Decision orchestration: `src/calc/decision/index.ts#L97`
- Ranked attention queue: `src/calc/decision/index.ts#L167`
- Worker/API integration: `src/routes/decision.ts#L8`

## Connected to
- Consumes [Computed report](../product-portfolio/computed-report.md), [Portfolio risk](../product-portfolio/portfolio-risk.md), market data and prior [Decision journal](decision-journal.md) state.
- Feeds the browser decision panel and outcome journal.
- V1 is retained as a comparison/reference surface, not the authoritative decision engine.

## If you change this
**Hits**
- Decision types, gates, regime/features/score/transition/explanation, journal writes, API response mapping, UI action labels, golden scenarios and Python reference parity.

**Does not hit**
- Daily Losers screening unless its candidate verdict consumes a changed decision contract.

## Surfaces
- Worker report/API, scheduled decision outcome processing, browser Decision V2 module, Vitest and Python tests.

## See
- [Decision engine](../../../src/calc/decision/index.ts)
- [Decision API routes](../../../src/routes/decision.ts)

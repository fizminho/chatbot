---
type: object
status: verified
universe: live
area: product-portfolio
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Portfolio risk

Portfolio risk diagnostics describe concentration, stop exposure and V2 portfolio-level risk measures without placing orders or changing sizing.

## Why this shape
Risk diagnostics are read-only. Incomplete combined valuation, FX or history withholds portfolio-wide metrics instead of silently mixing currencies or inventing coverage.

## Shape
- Deterministic report aggregation: `src/calc/report.ts#L235`
- Decision output and ranked attention queue: `src/calc/decision/index.ts#L97`, `#L167`
- Portfolio state inputs: [Portfolio state](portfolio-state.md).

## Connected to
- Consumes report valuation, market history and position state.
- Supplies context to [Decision Engine](../decision-research/decision-engine.md).
- Not a trade-sizing or order-execution service.

## If you change this
**Hits**
- Combined valuation completeness, FX/history alignment, risk report panels, attention queue, decision gates and associated TS/Python tests.

**Does not hit**
- Broker execution; this product is read-only and has no order-placement surface.

## Surfaces
- Worker report, browser risk/decision panels, tests and journal diagnostics.

## See
- [Report aggregation](../../../src/calc/report.ts)

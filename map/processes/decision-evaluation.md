---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/product-portfolio/computed-report.md
  - ../objects/product-portfolio/portfolio-risk.md
  - ../objects/decision-research/decision-journal.md
produces:
  - ../objects/decision-research/decision-engine.md
  - ../objects/decision-research/decision-journal.md
---

# Decision evaluation and journaling

The decision path derives an action from deterministic report inputs and prior journal state, then records idempotent decision/outcome observations.

## Input
- Working: computed position/report data, current market observations and prior decision rows.
- Reference: `src/calc/decision/` pure decision modules and journal schema.

## Movement
1. Route/report orchestration builds `DecisionInput` from the deterministic report and relevant state.
2. `decidePosition` in `src/calc/decision/index.ts#L97` evaluates gates, regime, score and transition.
3. `buildDecisionActionQueue` at `src/calc/decision/index.ts#L167` ranks attention items.
4. Decision routes/journal functions persist versioned results and evaluate due outcome horizons.

## Output
- Decision V2 action/explanation/attention queue and versioned journal/outcome rows.

## Hits / Does not hit
**Hits**
- Decision contracts, gates, features, regime/score/transition, legacy mapping, journal schema, API/UI and Python reference tests.

**Does not hit**
- Daily Losers candidate verdict unless a shared decision contract is explicitly consumed there.

## Check
- `test/decision/`, decision journal tests, Python reference tests and CI.

## See
- [Decision Engine](../objects/decision-research/decision-engine.md)
- [Decision journal](../objects/decision-research/decision-journal.md)

---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/decision-research/daily-losers-discovery.md
  - ../objects/product-portfolio/market-data.md
  - ../objects/decision-research/news-evidence.md
produces:
  - ../objects/decision-research/loser-assessment.md
---

# Daily Losers research

The Daily Losers workflow discovers liquid decliners, assesses structural stabilisation and risk, enriches with bounded evidence, and journals verdicts/outcomes.

## Input
- Working: US/Bursa mover pools, market candles, benchmark candles, cached news evidence and candidate history.
- Reference: `src/data/movers.ts`, `src/calc/losers/`, `src/jobs/losers.ts`.

## Movement
1. Retrieve a daily decliner pool from Yahoo/Oanor and normalize market symbols.
2. Apply market-specific liquidity metrics and candidate queue constraints.
3. Fetch budgeted candles/benchmark context through cache-aware market-data helpers.
4. `buildLosersAssessment` in `src/calc/losers/assessment.ts#L61` builds deterministic structure and verdict.
5. Optional bounded news context is attached; the journal records the result and later outcomes.
6. The browser shows candidate and evaluation panels; a candidate verdict is not an order.

## Output
- Ranked research candidates, verdict/plan data and journal/outcome records.

## Hits / Does not hit
**Hits**
- Movers adapters, liquidity gates, Yahoo budget, benchmark cache, assessment/verdict, news evidence, journal, opportunity API/UI and tests.

**Does not hit**
- Held-position holdings quantities and transaction ledger.

## Check
- Loser assessment/journal Vitest suites, Python references and scheduled-job tests.

## See
- [Discovery source](../../src/data/movers.ts)
- [Assessment](../../src/calc/losers/assessment.ts)
- [Backfill job](../../src/jobs/losers.ts)

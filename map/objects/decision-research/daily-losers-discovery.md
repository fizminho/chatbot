---
type: object
status: verified
universe: live
area: decision-research
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Daily Losers discovery

Daily Losers discovery retrieves US and Bursa decliner pools, normalizes candidates and applies market-specific liquidity filters before deeper assessment.

## Why this shape
Discovery and assessment are separate. A decliner is only a research candidate; it is not automatically a potential buy or an instruction.

## Shape
- Liquidity rules and metrics: `src/data/movers.ts#L2`
- Market provider retrieval: `src/data/movers.ts#L27`
- Full research backfill: `src/jobs/losers.ts#L15`

## Connected to
- Supplies candidates to [Loser assessment and journal](loser-assessment.md).
- Uses [Market data](../product-portfolio/market-data.md) and benchmark context.
- News evidence is a separate bounded input, not the discovery authority.

## If you change this
**Hits**
- Source adapters, symbol mapping, liquidity thresholds, candidate queue, Yahoo refresh budget, assessment inputs, refresh/cache UI and tests.

**Does not hit**
- Held-position Decision Engine scoring unless a shared feature or report contract is changed.

## Surfaces
- Oanor Bursa screener, Yahoo Finance, Worker KV/D1, opportunity UI and scheduled research.

## See
- [Daily mover sources](../../../src/data/movers.ts)
- [Loser research job](../../../src/jobs/losers.ts)

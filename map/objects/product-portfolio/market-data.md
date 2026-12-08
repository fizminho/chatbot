---
type: object
status: verified
universe: live
area: product-portfolio
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Market data

Market data is fetched and normalized by Yahoo adapters, cached in KV, and supplemented by external daily-loser source data.

## Why this shape
The Worker budget limits Yahoo refreshes to 12 symbols per invocation. Cache boundaries and freshness are part of correctness, not merely performance.

## Shape
- Daily loser source and liquidity filters: `src/data/movers.ts#L2`, `#L27`
- Report refresh orchestration and data inputs: `src/calc/report.ts#L235`
- Worker/cache bindings and schedules: `wrangler.toml#L1`, `#L34`

## Connected to
- Feeds [Computed report](computed-report.md), [Decision Engine](../decision-research/decision-engine.md), and [Daily Losers discovery](../decision-research/daily-losers-discovery.md).
- News evidence is separate from price/volume data.

## If you change this
**Hits**
- Indicators, brackets, freshness, report aggregation, decision features, loser screening, KV cache keys and Yahoo-budget tests.

**Does not hit**
- Accounting transaction replay unless dated prices or FX inputs/semantics change.

## Surfaces
- Yahoo Finance, Oanor Bursa screener, Worker KV, scheduled jobs, report and opportunity routes.

## See
- [Mover sources and liquidity filters](../../../src/data/movers.ts)

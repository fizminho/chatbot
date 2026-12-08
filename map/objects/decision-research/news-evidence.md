---
type: object
status: verified
universe: live
area: decision-research
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# News evidence

News evidence loads and caches bounded portfolio/news context and may apply an optional schema-validated classifier; deterministic keyword classification remains the fallback/authority when the optional classifier is disabled or invalid.

## Why this shape
News is an evidence overlay. It cannot create or upgrade a positive decision independently of deterministic gates and scoring.

## Shape
- Portfolio news loading and cache: `src/news/context.ts#L92`, `#L233`
- News classifier and related modules live under `src/news/`.
- Optional classifier is disabled by default in runtime configuration.

## Connected to
- Adds evidence to [Decision Engine](decision-engine.md), [Loser assessment and journal](loser-assessment.md) and [AI advice path](../runtime-delivery/ai-advice.md).
- News is not the market-data source and not a substitute for price/volume validation.

## If you change this
**Hits**
- RSS ingestion, classification schema, cache keys/TTL, article metadata audit, prompt context, assessment overlays and related tests.

**Does not hit**
- Market candle indicators unless news is explicitly added to their inputs.

## Surfaces
- RSS publishers, Worker KV/D1, AI classifier provider, browser news panels and tests.

## See
- [News context loading](../../../src/news/context.ts)

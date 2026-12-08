---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# AI advice path

AI advice is an optional prose layer over deterministic report data, routed through configured providers and structured-output validation.

## Why this shape
The numeric trust boundary belongs to deterministic code. Provider output must not invent unsupported numbers or issue unsafe trade instructions; invalid output falls back to deterministic reporting.

## Shape
- Provider router entry: `src/ai/router.ts#L34`
- Structured output parsing and evidence resolution: `src/ai/structured-output.ts#L112`
- Assistant endpoints: `src/routes/assistant.ts`
- News evidence input: [News evidence](../decision-research/news-evidence.md).

## Connected to
- Consumes [Computed report](../product-portfolio/computed-report.md) and bounded news context.
- Serves chat and saved holding-analysis surfaces.
- Provider secrets and cost/budget settings are external Worker configuration, not source files.

## If you change this
**Hits**
- Provider task routing, model fallback, budget reservation/settlement, prompt sections, JSON schema, numeric evidence guard, deterministic fallback, UI commentary and provider tests.

**Does not hit**
- Deterministic portfolio arithmetic unless the report input contract is changed.

## Surfaces
- Cloudflare Worker secrets, ILMU/Gemini APIs, D1 usage ledger, assistant API, browser chat/news and tests.

## See
- [Provider router](../../../src/ai/router.ts)
- [Structured output validation](../../../src/ai/structured-output.ts)

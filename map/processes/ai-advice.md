---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/product-portfolio/computed-report.md
  - ../objects/decision-research/news-evidence.md
produces:
  - ../objects/runtime-delivery/ai-advice.md
---

# AI advice and news overlay

AI advice receives deterministic portfolio context, selects an allowed provider/model, validates structured output and falls back safely when output is invalid or unavailable.

## Input
- Working: user question or holding-analysis request, computed report JSON and bounded news context.
- Reference: `src/ai/router.ts`, `src/ai/structured-output.ts`, prompt sections and provider configuration.

## Movement
1. Assistant route builds a task-specific request from the deterministic report and scoped context.
2. `generateRoutedPortfolioAdvice` in `src/ai/router.ts#L34` selects the task provider and fallback chain.
3. Structured output is parsed and numeric placeholders are resolved against deterministic evidence.
4. Invalid output is rejected; deterministic report content remains the fallback.
5. Provider usage/cost metadata is persisted without prompts or portfolio content.

## Output
- Validated prose/structured commentary or deterministic fallback; optional usage ledger updates.

## Hits / Does not hit
**Hits**
- Prompt sections, task routing, provider model map, budget ledger, output schema, numeric validation, news context and chat/analysis UI.

**Does not hit**
- Core arithmetic or decision score unless the supplied deterministic JSON changes.

## Check
- AI router, provider fallback and structured-output validation Vitest suites.

## See
- [Provider router](../../src/ai/router.ts)
- [Structured output](../../src/ai/structured-output.ts)

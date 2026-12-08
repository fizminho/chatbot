---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Persistence and migrations

D1 is the persistent store for holdings, transactions, chat, journals, accounting diagnostics and monitoring state; SQL migrations are an append-only deployment history.

## Why this shape
Applied migrations are immutable operational history. Duplicate historical prefixes are retained; new migrations must follow the current sequence rather than renaming old files.

## Shape
- SQL migration set: `migrations/*.sql`
- D1 access from portfolio and journal modules: `src/portfolio.ts#L44`, `src/calc/decision/journal.ts#L47`, `src/calc/losers/journal.ts#L54`
- Database binding: `wrangler.toml#L22`

## Connected to
- Persists [Portfolio state](../product-portfolio/portfolio-state.md), [Accounting and cash](../product-portfolio/accounting-cash.md), [Decision journal](../decision-research/decision-journal.md) and loser journal state.
- KV is a separate cache/coordination store, not the D1 schema.

## If you change this
**Hits**
- Migration ordering and idempotency, D1 queries, required-schema readiness checks, import/export, test fixtures and deployment workflow.

**Does not hit**
- Pure calculations that do not read/write a changed persisted field.

## Surfaces
- Cloudflare D1 database `chatbot-db`, Wrangler migration application, Worker readiness endpoint and CI dry run.

## See
- [Migration files](../../../migrations/)
- [Worker resource config](../../../wrangler.toml)

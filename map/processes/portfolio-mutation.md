---
type: process
status: verified
universe: live
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
consumes:
  - ../objects/product-portfolio/portfolio-state.md
  - ../objects/product-portfolio/accounting-cash.md
produces:
  - ../objects/product-portfolio/portfolio-state.md
  - ../objects/product-portfolio/accounting-cash.md
---

# Portfolio mutation and accounting

Authorized portfolio API/command handlers validate user input and persist holdings, transactions or cash movements; accounting views replay persisted activity without executing broker orders.

## Input
- Working: authenticated request/command, ticker, transaction/cash fields and current D1 state.
- Reference: `src/routes/portfolio.ts`, `src/portfolio.ts`, fee and accounting calculation modules.

## Movement
1. The route authenticates the request and validates path/body fields.
2. Command or mutation logic applies the supported portfolio state change in D1.
3. Accounting/report functions replay transactions and compute current views from persisted state.
4. Browser activity/holdings/performance panels refresh from API responses.

## Output
- Updated D1 portfolio state and read-only accounting/report response. No broker order is sent.

## Hits / Does not hit
**Hits**
- Request validation, transaction replay, fees, cash balance, import/export, D1 schema and portfolio/accounting tests.

**Does not hit**
- External brokerage execution or order status because no broker integration is part of this app.

## Check
- Portfolio API and accounting Vitest suites, Python reference tests and migration dry-run validation.

## See
- [Portfolio routes](../../src/routes/portfolio.ts)
- [Portfolio calculations](../../src/portfolio.ts)

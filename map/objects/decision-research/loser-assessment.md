---
type: object
status: verified
universe: live
area: decision-research
audited_at: 2026-12-08
audited_commit: ecf079494d3d165a2d0b259aaeb1d1d103c09d82
---

# Loser assessment and journal

Loser assessment combines benchmark-relative drop cause, trend/stabilisation, structural plan and bounded evidence into a deterministic research verdict, then journals observations and outcomes.

## Why this shape
Discovery, deterministic assessment, optional news evidence and outcome evaluation remain separable so a weak candidate source cannot bypass stabilisation and risk checks.

## Shape
- Assessment composition: `src/calc/losers/assessment.ts#L61`
- Journal writes and outcome operations: `src/calc/losers/journal.ts#L54`
- Scheduled orchestration: `src/jobs/losers.ts#L15`

## Connected to
- Consumes [Daily Losers discovery](daily-losers-discovery.md), [Market data](../product-portfolio/market-data.md), benchmark candles and [News evidence](news-evidence.md).
- Produces candidate verdicts and journal rows.
- Does not alter holdings or place orders.

## If you change this
**Hits**
- Stabilisation assessment, structural plan/verdict, benchmark refresh, news budget, journal/outcomes, candidate UI, queue diagnostics and TS/Python tests.

**Does not hit**
- Existing holding quantities or transaction accounting.

## Surfaces
- Worker opportunity/research routes, D1 journal, scheduled job, browser Daily Losers panels and tests.

## See
- [Assessment logic](../../../src/calc/losers/assessment.ts)
- [Loser journal](../../../src/calc/losers/journal.ts)

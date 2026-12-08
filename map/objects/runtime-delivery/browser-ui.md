---
type: object
status: verified
universe: live
area: runtime-delivery
audited_at: 2026-12-08
audited_commit: 0e3058e94fd9df4573c7a9070d416b014cdcec1c
---

# Browser UI

The browser app is an ES-module interface with `public/app.js` as the orchestrator and feature modules under `public/modules/`.

## Why this shape
The orchestrator coordinates navigation and shared loading while feature modules own view-specific rendering and interactions. API response fields remain compatibility-sensitive.

## Shape
- Module imports and orchestration: `public/app.js#L1`
- UI assets and feature modules: `public/modules/`, `public/index.html`, `public/styles.css`.

## Connected to
- Reads API routes through fetch calls; displays report, holdings, decision, Daily Losers, news, chat and accounting surfaces.
- Performance includes the portfolio-value timeline plus V1/V2 decision outcome comparisons from `/api/decision-outcomes/evaluation`, rendered by `public/modules/decision-performance.js`.
- Depends on [API routing](api-routing.md) and [Computed report](../product-portfolio/computed-report.md).
- Not a source of calculation truth.

## If you change this
**Hits**
- Browser module contracts, DOM selectors, accessibility/responsive behaviour, API field usage, decision-outcome sample suppression (30 resolved observations), browser syntax/import checks and UI tests.

**Does not hit**
- Worker calculations unless API request or response shape changes.

## Surfaces
- Web app at `sembang.binalah.com`, static assets served by the Worker, mobile browser and desktop browser.

## See
- [Browser orchestrator](../../../public/app.js)
- [Browser feature modules](../../../public/modules/)

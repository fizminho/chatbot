# UI-11 — Full Portfolio Management Dashboard

**Status:** Planning baseline approved for implementation sequencing. UI-10 source implementation is committed and latest-main GitHub Actions validation passed. Production deployment and hands-on iPhone Safari acceptance remain external release gates; do not treat them as complete.

**Repository:** `fizminho/chatbot`  
**Date:** 1 December 2026  
**Target:** Make the portfolio workspace useful without requiring the user to type into Assistant for routine portfolio review and management.

## 1. Product outcome

The app opens to a trustworthy portfolio overview. From there the user can inspect holdings, understand performance and risk, manage cash and transactions, evaluate a potential purchase, and review position-level TP/SL levels. Assistant remains available for questions, not as the primary interface.

The existing TypeScript calculation engine and D1 ledger remain authoritative. This phase is primarily presentation, structured read APIs, and workflow completion. Do not duplicate accounting or risk calculations in browser JavaScript.

## 2. Scope and guardrails

- Mobile-first, designed and acceptance-tested at 320–430 CSS px before desktop polish.
- Retain Cloudflare Workers + D1 + KV, Yahoo daily data and optional Gemini prose. No paid services or new paid dependencies.
- No broker connection, order placement, auto-trading or automatic financial decisions.
- No live portfolio mutation during implementation or QA. Use mocked fixtures or an isolated test database.
- Keep USD and MYR accounting, P/L, allocation, concentration, cash sufficiency and stop-risk separate. Existing combined MYR estimate remains display-only and must disclose FX date/source.
- All market-derived data must show source, candle date and freshness. A daily close must never be called a live price.
- All financial mutations require review/confirmation, Access authentication, same-origin validation, server-side idempotency and audit.
- Preserve existing holdings, transaction, cash-movement, monitoring, trailing-stop and portfolio-history semantics. No silent rewrite or destructive cleanup.
- Use the existing cash ledger as the sole cash source. Do not add a second cash balance.
- No migration unless an implemented screen demonstrably needs new persisted data. Every migration must be additive, documented and exercised by Wrangler CI/deploy workflow.

## 3. Information architecture

Keep the existing mobile bottom navigation and desktop side navigation. The primary destinations are:

1. **Overview** — total picture, currency summaries, allocation and attention items.
2. **Holdings** — searchable positions and quick access to detail.
3. **Analysis** — portfolio risk, concentration, allocation and data quality.
4. **Performance** — native-currency history and flow-adjusted absolute change.
5. **Activity** — trades, cash ledger, import/export and audit-friendly history.
6. **Assistant** — existing chat and session history.

Opportunities remains reachable from Analysis/Holdings as a focused workflow; do not crowd the primary navigation with another top-level tab. Settings and portfolio controls can live behind a clearly labelled settings action.

## 4. Overview — decision-ready portfolio snapshot

### Required content
- Separate USD and MYR cards: market value, invested value/cost, cash, unrealised P/L and realised P/L where history is complete.
- Optional combined MYR estimate only when both currency totals and a valid fresh FX quote exist. Display rate, quote date and source beside it.
- Counts: open positions, stale/unpriced positions, positions with missing stop levels and incomplete transaction history.
- Allocation by holding and asset type within each currency.
- Risk/attention list: stop breached/near stop, TP1/TP2 reached, gain protected, weak reward/risk, stale prices and concentration flags.
- Quick actions: record buy/sell, cash movement, add position draft, export backup and analyse opportunity.

### Acceptance
- A user can understand the current portfolio without opening Assistant.
- No USD/MYR addition is presented as accounting value.
- Incomplete data is visible and not silently removed from denominators.
- Every attention item opens the relevant detail or explains why it cannot.

## 5. Holdings — fast portfolio scanning

- Mobile cards show ticker/name, currency, quantity, latest daily close/date, market value, P/L and %, currency weight, management state and stop/TP summary.
- Desktop table supports sort/filter by currency, asset type, status, stale data and incomplete valuation.
- Search by ticker and display name.
- Show manual NAV/manual fallback distinctly from Yahoo observations.
- Existing metadata edit, buy, sell and NAV flows remain the only mutation paths; preserve review and idempotency.
- Draft positions with zero quantity must be visually distinct from active holdings.

### Acceptance
- A position can be identified and its main risk understood from the mobile card without horizontal scrolling.
- Sorting/filtering is presentation-only and cannot alter financial values.
- Buy/sell results reconcile to Activity and cash ledger.

## 6. Position detail — single-position command centre

Reuse the existing chart API and server-calculated levels:
- Daily close history with 1M/3M/6M/1Y range.
- Average cost, technical stop, effective stop, trailing stop, gain-lock floor, TP1 and TP2 overlays.
- Label price, date and percentage distance for each active level.
- Indicator summary and management state.
- Dated monitoring-history observations; never interpolate or fabricate missing dates.
- Transaction history for that ticker and a concise accounting summary.
- Clear action entry points for buy, sell, edit metadata and MMF NAV.
- MMF positions show NAV and accounting details, not a misleading equity candle chart.

### Acceptance
- Chart levels match the API/report values exactly.
- Every overlay can be toggled and has a text equivalent.
- Chart remains usable with touch, keyboard and reduced motion.

## 7. Analysis — portfolio-level risk and quality

- Currency-separated allocation and concentration.
- Stop-risk amount and coverage by currency, including missing-stop positions.
- Data quality centre: stale/undated prices, manual fallbacks, unpriced assets, missing levels, unsupported symbols and transaction replay mismatches.
- Show methodology and completeness beside every aggregate.
- Add scenario analysis only as a separate, explicitly hypothetical view; never save a scenario as actual performance.
- Do not introduce beta screening in this release.

### Acceptance
- Analysis values are sourced from ComputedReport or deterministic server calculations.
- Partial valuations are labelled incomplete and never presented as a complete risk total.
- User can navigate from each warning to the affected holding.

## 8. Performance — honest portfolio history

- Keep USD and MYR histories separate with a currency selector.
- Display daily portfolio value and cash/invested components when available.
- Retain the existing baseline and net-external-flow adjusted absolute change formula.
- Explicitly state that the current metric is not TWR, IRR, CAGR or a percentage return.
- Mark manual-data snapshots and show gaps for incomplete valuations.
- Do not fabricate pre-activation history or backfill from current prices.

### Acceptance
- Contributions and withdrawals are not reported as investment profit.
- The displayed value and adjusted change reconcile to stored snapshots and cash movements.
- No cross-currency performance aggregation is introduced.

## 9. Activity and cash management

- Unified chronological view with clear transaction/cash movement type, ticker where relevant, quantity, price, fee, amount, currency and timestamp.
- Filter by currency, ticker and activity type.
- Make cash balances visible by currency and link to the authoritative cash ledger.
- Deposit, withdrawal, dividend, interest, fee and adjustment actions retain review/confirm, audit and idempotency.
- Buy/sell settlements must continue to reconcile atomically with holdings and transactions.
- Backup export and restore controls must explain scope and destructive consequences. Never run restore against production as part of ordinary QA.
- Keep CSV import constrained to its documented safe semantics unless a separate migration-safe import design is approved.

### Acceptance
- Every balance reconciles to the sum of cash movements.
- Every trade is traceable to its transaction and corresponding settlement.
- Retry after network ambiguity cannot duplicate a movement.

## 10. Opportunities integration

Retain UI-10 as the candidate evaluation workflow:
- Analyse a potential ticker without creating a holding.
- Show reference entry at latest daily close, TP/SL, risk/reward, setup quality and portfolio fit.
- Simulate planned quantity or spend, fee and remaining cash in the matching currency.
- Compare an additional purchase with the current position and existing management/trailing stop.
- Clearly distinguish technical setup quality from portfolio fit.
- Never submit an order or mutate holdings/cash/trailing state.

The Opportunities entry point should be discoverable from Analysis and Holdings and should return to the originating context.

## 11. Structured API and calculation architecture

- Reuse `GET /api/dashboard`, holdings/chart/activity/history/settings/export APIs and existing UI-10 `POST /api/opportunities/analyse` where contracts are adequate.
- Prefer extending a typed response over creating duplicate endpoints.
- Keep report orchestration, accounting, indicators, brackets, risk and sizing in `src/calc/*` and Worker services.
- Browser code is responsible for rendering, form validation hints and interaction state only. Server validation remains authoritative.
- Every read endpoint is Access-authenticated and no-store.
- Every mutation is Access-authenticated, same-origin checked, bounded, idempotent and audited.
- Do not expose secrets, Access tokens, raw provider payloads or sensitive chat/portfolio data in logs.
- Avoid Gemini calls for dashboard rendering and deterministic calculations.

## 12. Delivery sequence

Implement in small slices. Validate each slice before moving on.

### UI-11A — Release baseline and mobile shell audit
- [ ] Confirm latest-main validation and record exact commit/run.
- [ ] Verify Cloudflare /health reports the expected UI-10 version.
- [ ] Verify authenticated read-only diagnostics reports all required tables/columns ready.
- [ ] Verify current production migration state through the established Wrangler workflow; do not manually run SQL.
- [ ] Complete iPhone Safari smoke test of navigation, dashboard, holdings, charts, Activity, Performance and Opportunities.
- [ ] Confirm backup export can be downloaded and stored privately; do not perform production restore.
- [ ] Record all findings before making UI-11 changes.

### UI-11B — Overview and navigation polish
- [ ] Audit current Overview against section 4 and remove redundant or misleading metrics.
- [ ] Add accessible allocation visualisations with exact-value text equivalents.
- [ ] Improve attention cards and navigation to affected holdings.
- [ ] Add loading, empty, stale, partial, provider-error and auth-error states.
- [ ] Validate 320–430px, iOS safe areas, keyboard, desktop and reduced motion.

### UI-11C — Holdings and position detail completion
- [ ] Complete mobile card hierarchy and desktop sorting/filtering.
- [ ] Improve position detail level labels, chart touch interaction and transaction context.
- [ ] Verify all level values against server API fixtures.
- [ ] Verify MMF-specific detail state and unpriced/stale cases.

### UI-11D — Analysis and risk centre
- [x] Improve per-currency stop-risk presentation with explicit covered/eligible counts and missing-stop drill-down.
- [x] Make coverage, incomplete valuation and manual-source states prominent.
- [x] Link risk, concentration and data-quality warnings to position detail.
- [ ] Add deterministic scenario analysis only if it can be isolated from actual portfolio state.

### UI-11E — Performance and Activity
- [x] Improve performance chart/table, baseline explanation and external-flow disclosure with 30/90/180 snapshot ranges and completeness labels.
- [x] Unify transaction and cash movement activity presentation without losing source record type.
- [x] Add type, currency and text filters with independent cursor pagination for trades and cash movements.
- [x] Add API coverage for cash ledger cursor validation and currency-separated balance aggregation; existing portfolio-history tests cover flow-adjusted snapshot calculations.

### UI-11F — Final acceptance and release
- [x] TypeScript build, JavaScript syntax, Vitest, Python reference tests, npm audit and Wrangler deploy dry-run pass.
- [x] Add/maintain API tests for auth, same-origin, idempotency, validation and accounting invariants.
- [ ] Complete iPhone Safari acceptance at 320–430px and desktop smoke test.
- [ ] Verify Cloudflare production deployment separately from GitHub CI.
- [ ] Verify read-only production diagnostics and a read-only report reconciliation.
- [ ] Obtain explicit user approval before any production import, restore, trade, cash movement or portfolio data mutation.
- [x] Update `docs/PLAN.md` and this document with commit SHA, CI run, configured Worker version and CI QA evidence.

## 13. Out of scope

- Automated trading, broker connectivity or order placement.
- Paid market-data/charting services.
- Guaranteed live/intraday quotes.
- Automatic tax calculations or tax-lot optimisation.
- Beta-based risk scoring.
- Invented historical performance or reconstructed cash history.
- Multi-currency accounting consolidation without a separately specified and tested FX methodology.

## 14. Current release facts at planning start

- UI-10 implementation is committed on main. The latest main commit at planning time is `aaee035e6b70f7be9fb96603be7fb509c9716d1a`.
- GitHub Actions run [#46561048949](https://github.com/fizminho/chatbot/actions/runs/46561048949) for that latest commit completed successfully.
- UI-10 release version configured in Wrangler is `ui10-opportunities-20261201`.
- Cloudflare production deployment and manual iPhone Safari acceptance have not been independently verified in this planning pass.
- No production portfolio mutation was performed.


## UI-11D implementation record — 1 December 2026

- Portfolio stop-risk cards now show native-currency worst-case loss, percentage of that currency's portfolio value, covered/eligible counts, and explicit incomplete coverage.
- Missing-stop tickers and covered positions can be opened directly from Analysis.
- Concentration warnings and every data-quality row link to the affected position detail.
- Data quality now distinguishes manual valuations and unavailable provider observations from dated market data, and exposes five summary counts.
- Analysis remains read-only and uses the existing ComputedReport values. No new accounting or risk calculation, D1 schema, migration, paid dependency, or portfolio mutation was introduced.
- UI assets use cache version `20261201-ui11d`.
- Automated validation and production deployment are release gates and must be recorded after the commit.


## UI-11E implementation record — 1 December 2026

- Performance view now supports 30/90/180 snapshot ranges, a currency-separated chart, baseline and completeness disclosure, external-flow list, and a compact snapshot table showing invested value, cash, priced coverage and quality.
- Performance remains an absolute currency change excluding recorded external flows. No percentage return, TWR, IRR, CAGR, or invented pre-ledger history is displayed.
- Activity view now merges trade and cash movement records into one date-sorted feed while retaining each source type and its native-currency amount.
- Added type, currency and text filters. Older trades and cash movements use their own API cursors so overlapping IDs from separate tables cannot corrupt pagination.
- Cash balances remain separately visible and authoritative from the existing cash ledger.
- No schema migration, new dependency, accounting change or portfolio mutation was introduced.
- UI assets use cache version `20261201-ui11e`.
- Automated validation and production deployment are release gates and must be recorded after the commit.


## UI-11F acceptance audit — 1 December 2026

- Reviewed the six primary views, the secondary Opportunities and position-detail views, shared navigation, mobile stylesheet, dashboard/read APIs and the Worker route/authentication boundaries.
- Found and corrected a mobile navigation layout defect: the bottom navigation exposed six destinations while its grid defined five columns. It now uses six equal, shrink-safe columns. Asset cache version is 20261201-ui11f.
- Added test/ui-shell.test.ts to guard the six bottom-navigation items, six primary view targets and six-column layout.
- Added test/access.test.ts to verify unauthenticated dashboard reads return 401 before portfolio data is accessed. Existing API tests continue to cover same-origin mutation checks, payload validation, idempotency replay/conflicts, cash-ledger pagination and currency-separated balances.
- Existing calculation tests cover portfolio accounting, cash/transaction currency separation, snapshot external-flow handling, risk and opportunity sizing. No new accounting logic, migration, dependency, provider or portfolio mutation was introduced in this audit.
- Initial validation exposed that the repository intentionally has no Node type package for TypeScript tests. The static HTML/CSS regression test was moved to a JavaScript Vitest file, keeping runtime dependencies unchanged. A fresh full GitHub Actions validation is pending. Production deployment, read-only production diagnostics/reconciliation and physical iPhone Safari/desktop acceptance remain unverified and are not claimed complete.
- Worker APP_VERSION is now ui11-full-portfolio-20261201 so a successful Cloudflare deployment can be distinguished from the earlier UI-10 release at /health.

- The first Vitest run then caught a test-selector assumption: the active first navigation item has the additional active class. The regression assertion now counts both active and inactive nav-item classes; this was a test-only correction, not another application defect.


### UI-11F CI acceptance result — 1 December 2026

- Latest accepted commit: b656508a2f59831bfb57af277546d7fab7e66e06.
- GitHub Actions [run #508](https://github.com/fizminho/chatbot/actions/runs/46591385708) completed successfully. It passed npm audit (high threshold), TypeScript build, browser JavaScript syntax check, all 143 Vitest tests, Python reference unit tests and Wrangler deploy dry-run.
- Added one Cloudflare Access rejection test and two static mobile-shell assertions. Existing API/accounting suites cover mutation origin, validation, idempotency, currency-separated cash balances and portfolio calculations.
- Configured Worker release marker: ui11-full-portfolio-20261201. This is the intended version to verify at /health after deployment; it is not evidence that production has deployed.
- The six-item mobile navigation now has six equal columns and its cache key is ui11f.
- Production deployment/version, authenticated read-only diagnostics and report reconciliation, and physical iPhone Safari (320–430px) plus desktop acceptance remain pending. No production import, restore, trade, cash movement or portfolio mutation was performed.

# Sembang Portfolio Workspace — UI Improvement Plan

**Status:** UI-0 through UI-8 are implemented in source. Latest-main GitHub Actions validation passed (run #46554588287, commit `c32056b6fe639adfddef8a1836cd646c247245aa`). Cloudflare production deployment, remote D1 migration status, authenticated diagnostics result, first live Cron snapshot and manual iPhone Safari QA remain unverified. No production holdings, cash, trade or restore operations were performed.
**Target:** Turn Sembang from a chat-first portfolio bracket advisor into a mobile-first portfolio management and analysis workspace. Chat remains available as an optional assistant.
**Repository:** `fizminho/chatbot`
**Primary constraint:** Reuse the existing deterministic TypeScript portfolio engine and D1 data. The browser displays and submits data; it must not independently calculate portfolio accounting, brackets, trailing stops, indicators, or risk.

---

## 1. Product direction

Sembang should open directly into a portfolio dashboard. The user should be able to understand the whole portfolio, inspect a position, review its stop/target levels, record activity, and maintain holdings without typing slash commands.

The chat is a supporting interface, not the application's navigation or primary workflow.

### Design principles

1. **Dashboard first:** opening the app shows the latest portfolio state, not an empty chat transcript.
2. **Mobile first:** design for a narrow iPhone viewport first, then expand to tablet and desktop.
3. **One calculation engine:** all financial calculations come from existing `src/calc/*` modules and the shared report pipeline.
4. **Native currencies stay separate:** USD and MYR totals, allocation, concentration and stop-risk remain separate. The existing optional combined MYR estimate is display-only and must be labelled as indicative.
5. **Clear provenance:** every market-derived figure shows its source, daily candle date and freshness state. Manual NAV/price values must be distinguishable from Yahoo observations.
6. **No silent financial mutations:** buy, sell, cash, import, edit and close actions show a review/confirmation step and a clear success/failure result.
7. **Preserve the ledger:** transaction history is the audit trail. Do not let ordinary holding edits silently rewrite quantity, average cost or realised P/L.
8. **No order execution:** Sembang remains an analysis and record-keeping tool. It does not connect to a broker or place orders.
9. **Free-tier friendly:** retain Cloudflare Workers + D1 + KV + Yahoo data. Avoid paid charting services, paid APIs, and unnecessary frontend dependencies.
10. **Accessible and resilient:** keyboard support, visible focus, readable contrast, loading/empty/error states, reduced-motion support and graceful handling of missing data.

---

## 2. Proposed information architecture

Use a compact app shell with a persistent primary navigation. On mobile, use a bottom navigation bar with a small number of destinations; on desktop, use a side navigation rail.

| Area | Purpose | Main content |
|---|---|---|
| **Overview** | Whole-portfolio snapshot | Value, cost, P/L, currency cards, allocation, risk, attention list, portfolio value history when data supports it |
| **Holdings** | Manage and compare positions | Search/filter/sort table or mobile cards, value, P/L, weight, signal, freshness, management status |
| **Position detail** | Deep analysis of one holding | Price chart with average cost, stop-loss, TP1, TP2, trailing stop and gain-lock; indicators; history; transactions |
| **Activity** | Review the ledger | Buys, sells, fees, cash adjustments, imports and chronological audit trail |
| **Analysis** | Portfolio-level risk | Currency exposure, asset allocation, concentration, stop-risk scenarios, risk coverage and data completeness |
| **Assistant** | Optional conversational interface | Existing chat, session history and portfolio questions |
| **Settings** | Portfolio and data controls | Cash balances, import/export, manual NAV, market-data status and calculation assumptions |

The app should remember the last visited section, but default to Overview after sign-in unless a deliberate product decision changes this.

---

## 3. Overview dashboard

### 3.1 Portfolio summary

Show compact summary cards for:
- Total market value by native currency (USD and MYR separately).
- Cost basis by currency.
- Unrealised P/L and percentage by currency.
- Realised P/L by currency, with an explicit incomplete-history state where applicable.
- Cash and MMF value by currency.
- Number of open positions and number of positions with incomplete valuation.
- Optional combined MYR estimate only when the existing FX quote and both currency totals are valid and fresh. Display the FX rate, source and date beside it. It is not an accounting total.

Do not present a single grand total that adds USD and MYR without conversion. Do not convert native-currency weights or risk calculations.

### 3.2 Allocation visualisations

- Allocation by holding within each currency.
- Allocation by asset type (equity, ETF, MMF and cash) within each currency.
- Concentration flags using the existing >25% rule.
- Clearly label unpriced positions and incomplete allocations; never hide them in a chart denominator.

Prefer simple, responsive SVG or CSS visualisations generated from API data. A chart must have a text/table equivalent for accessibility and exact values.

### 3.3 Risk and attention panel

Prominently show:
- Positions whose latest daily close breached the current effective stop.
- Positions near stop (`stop_watch`).
- TP1/TP2 reached.
- Positions where gains are protected by the effective stop.
- Weak reward/risk or insufficient data.
- Stale/unknown market data.
- Concentration warnings.
- Portfolio stop-level risk by currency, with covered and missing positions.

Every warning links to the relevant position detail. Labels must explain that these are daily-close, educational review signals, not automatic orders or guarantees of execution.

### 3.4 Portfolio history

- position_monitoring_history remains the per-position dated TP/SL and market-observation history.
- portfolio_value_history stores one daily snapshot per currency, created by the weekday 08:30 Malaysia-time Cron after the deterministic report runs. It records total value, invested value, cash, position counts, valuation completeness and net external cash flows.
- History begins after the cash-ledger migration. No earlier portfolio values are reconstructed or fabricated.
- USD and MYR histories remain separate. Incomplete totals are stored as gaps; snapshots containing a manual fallback price/NAV are labelled manual_data.

---

## 4. Holdings workspace

### Desktop
A sortable, searchable table with:
- Ticker / name
- Type and currency
- Quantity
- Average cost
- Latest price and price date
- Market value
- Unrealised P/L and %
- Portfolio weight (within its currency)
- Effective stop, TP1 and TP2
- Management status and freshness

Allow filters for currency, asset type, status, stale data and unpriced/incomplete positions.

### Mobile
Use stacked position cards rather than squeezing the full table. Each card should show ticker, value, P/L, stop/target summary, status and freshness. Tap opens Position Detail. Put secondary values behind a compact expand control.

### Actions
- Add position
- Record buy
- Record sell
- Edit descriptive/market metadata
- Update MMF NAV
- Record deposits, withdrawals, dividends, interest, fees and balance adjustments through the cash ledger
- Import holdings with preview and confirmation
- Export holdings and transactions

Use bottom sheets or focused modal forms on mobile. Validate inputs inline and preserve entered values if the request fails.

---

## 5. Position detail and TP/SL graph

This is a core feature, not a decorative chart.

### 5.1 Price chart

Display one year of available daily candles from the existing Yahoo data layer, with:
- Daily close (and optionally OHLC candle view if it remains legible on mobile).
- Average cost reference line.
- Current effective stop-loss line.
- TP1 and TP2 lines.
- Persistent trailing stop / chandelier level.
- Separate 50% gain-lock floor when applicable.
- Optional support/resistance and Bollinger/SMA references, toggleable to avoid clutter.

Each horizontal level must have a clear label, price and percentage distance from the latest close. Distinguish the effective stop from the original technical stop and from the gain-lock floor.

### 5.2 Historical level context

Use `position_monitoring_history` to plot dated historical stop/TP/status points where available. Show gaps honestly. Do not interpolate missing trading days or fabricate old levels.

The current high-watermark trailing state is persisted separately in `position_trailing_state`. Show its high-watermark date and effective stop; do not pretend it is a complete pre-deployment history.

### 5.3 Chart interaction

- Mobile pinch/drag or simple range presets: 1M, 3M, 6M, 1Y.
- A selected candle reveals date, close and available OHLC.
- A level legend toggles overlays.
- Provide a compact accessible data table beneath the chart.
- If chart data is unavailable, show a useful empty state and the existing bracket summary instead.

### 5.4 Chart implementation

Prefer a small in-house SVG chart or a minimal dependency only after evaluating bundle size, licence, accessibility, touch support and Worker static-asset compatibility. No external chart CDN at runtime. No chart library may calculate portfolio or bracket values.

The chart API should return raw, validated observations and the existing calculated levels. The browser only renders them.

---

## 6. CRUD and transaction safety

The current application primarily exposes commands through `POST /api/chat`. A dashboard needs structured JSON APIs. Add only the endpoints and schema changes required by actual UI actions.

### 6.1 Read APIs

Proposed authenticated, no-store endpoints:
- `GET /api/dashboard`: structured output of the existing shared report pipeline, currency summaries, FX display-only estimate, completeness, risk, concentration and freshness.
- `GET /api/holdings`: holding metadata and current accounting fields.
- `GET /api/positions/:ticker/chart?range=1y`: validated daily candle series, current bracket overlays and historical monitoring levels.
- `GET /api/positions/:ticker/activity`: transactions and monitoring history for one ticker.
- `GET /api/activity`: paginated portfolio-wide transaction history.
- `GET /api/settings`: supported portfolio settings and cash balances.

Names are proposals, not a commitment to duplicate endpoints. Prefer a small consistent API surface and reuse existing service functions.

### 6.2 Mutation APIs

Potential endpoints:
- `POST /api/positions`: create a zero-quantity position (equivalent to existing `/newpos`).
- `PATCH /api/positions/:ticker`: update descriptive/market metadata only (name, Yahoo symbol, asset type, currency, volatility class), with explicit rules for fields that affect existing transactions.
- `POST /api/positions/:ticker/buys`: record a buy with quantity, price and fee.
- `POST /api/positions/:ticker/sells`: record a sell with quantity, price and fee.
- GET /api/cash-movements: read the cash movement ledger and current native-currency balances.
- POST /api/cash-movements: record a cash movement with server-side idempotency and audit.
- `PUT /api/positions/:ticker/nav`: update manual MMF NAV.
- `POST /api/import/preview` and `POST /api/import/confirm`: validate and preview before applying a bulk import.
- `GET /api/export`: export a backup of holdings, transactions and settings.

Reuse the same domain functions and D1 transaction/batch logic as chat commands. Do not maintain separate implementations for chat and UI.

### 6.3 Accounting integrity rules

- Quantity and average cost are derived from the holdings state and transaction ledger. A normal edit form must not overwrite them directly.
- Buy and sell actions create transaction rows, update holdings and append the corresponding native-currency cash settlement in one D1 batch. Buy cash flow is quantity × price + fee; sell cash flow is quantity × price − fee.
- Fees are retained and included using the existing accounting rules.
- A full sell closes the active position while preserving its transaction history.
- Do not hard-delete a position that has transactions. For an unused zero-quantity draft with no transaction history, deletion may be allowed after confirmation.
- Editing ticker, currency or Yahoo symbol after transactions exist needs a dedicated migration/reconciliation design. Do not silently rewrite transaction identities or currency history.
- Imported positions without a complete transaction ledger must remain visibly marked as imported/incomplete history. Import preview must warn when an existing ticker will be replaced.
- Cash changes are recorded in cash_movements. The migration carries forward existing cash settings as one opening-balance row per non-zero currency; historical trades are not replayed because the carried-forward balance is already current cash. New trades settle against cash from ledger activation.
- Every mutation uses server-side validation, authenticated Access, same-origin/CSRF protection, safe error responses and an auditable timestamp.
- Use optimistic concurrency or an updated-at/version check where two UI actions could overwrite each other.

### 6.4 CRUD scope recommendation

Start with **Create + Read + Update metadata + transaction-based buy/sell + close**. Defer destructive Delete for any position with history. This gives useful portfolio management without corrupting the ledger.

---

## 7. API and calculation architecture

Refactor only enough to expose a shared structured portfolio service:
1. Extract the current report pipeline into a reusable function that returns a typed report object plus diagnostics.
2. Keep the existing `/report` chat command as a formatter over that object.
3. Make `GET /api/dashboard` return the same object as JSON.
4. Make scheduled Cron use the same service and persistence path.
5. Keep Gemini prose optional and downstream of deterministic calculations. The dashboard must not require Gemini or spend model quota.
6. Keep Yahoo fetching, cache, D1 reads/writes and validation on the Worker side.
7. Do not send API secrets or internal provider errors to the browser.
8. Keep all authenticated API responses `Cache-Control: no-store` unless a specific safe caching policy is designed.

Avoid triggering the entire portfolio market refresh for every small UI action. The dashboard should have an explicit refresh control and a visible `as_of` timestamp. Position chart requests should use the existing Yahoo KV cache and sensible per-request limits.

The current report refresh budget processes up to 12 eligible Yahoo symbols per invocation. The UI must expose incomplete/queued data honestly and must not fire one uncapped request per ticker on initial page load.

---

## 8. Visual design and responsive behaviour

### Overall style
- Calm, information-dense financial workspace.
- Dark theme consistent with current Sembang styling, with restrained accent colours.
- Strong numeric hierarchy, tabular numerals and consistent currency formatting.
- Use red/amber/green only for meaningful financial states, not decoration.
- No oversized hero section; the portfolio data is the product.

### Mobile-first UX is the primary design constraint

Mobile is the reference layout, not a smaller desktop layout. Implement and test the 320–430px viewport first (including iPhone Safari with safe areas) before widening the layout.

- **Navigation:** fixed bottom tab bar with Overview, Holdings, Analysis, Performance, Activity and Assistant. Keep it above the iOS home indicator using safe-area insets. Use text labels with icons, a clear selected state and accessible tap targets of at least 44×44 CSS px.
- **Overview hierarchy:** show portfolio value by currency, data freshness, unrealised P/L, risk/attention alerts, then allocation and deeper metrics. Do not hide critical values in a carousel.
- **Thumb reach:** primary actions sit near the bottom or in a consistent floating action area, not in a tiny top-right icon. Avoid icon-only controls unless they have an accessible name.
- **Holdings:** stacked full-width cards on mobile, one position per card. Show ticker/name, market value, P/L, status and stop/TP summary without opening the card. Secondary metadata can expand inline. No horizontal scrolling to understand a position.
- **Position detail:** full-screen page/sheet with a persistent back affordance. Chart uses touch-friendly range controls and a readable level legend; critical TP/SL values remain visible as labelled rows below the chart.
- **Forms:** mobile bottom sheet or full-screen form, one-column layout, 16px minimum input font to prevent iOS zoom, correct numeric/decimal keyboards, explicit currency units, inline errors, sticky bottom submit/cancel actions and a review step for financial mutations.
- **Charts:** stay within viewport width; support touch selection without hover. Do not require pinch gestures to read values. Include an exact-value table or list.
- **Spacing and typography:** comfortable line-height, tabular numerals, no dense multi-column metric grids below 430px, and no text below 12px for important data.
- **Scrolling:** only the main content area scrolls; bottom navigation remains fixed. Avoid nested horizontal scroll areas and prevent modal background scroll.
- **iOS details:** use dynamic viewport height, safe-area insets and touch scrolling. Ensure keyboard opening does not cover the active input or submit button.
- **Progressive enhancement:** all core content and actions work without hover and with reduced motion. Desktop may add columns and side navigation but must not change the mobile information hierarchy.

### Desktop layout
- Side navigation.
- Wider overview with two-column analytical sections.
- Full sortable holdings table.
- Position chart and analysis panel side by side where space permits.

### States every screen must implement
- Initial loading / skeleton
- Empty portfolio
- Partial market data
- Stale data
- Provider unavailable
- API/authentication failure
- Mutation in progress
- Mutation success
- Validation failure
- No history available
- Reduced-motion preference

---

## 9. Suggested additional analysis features

Prioritise only after the core dashboard is stable:

1. **Contribution and realised performance:** show deposits/cash movements separately from investment gains. Do not label deposits as profit.
2. **Trade journal:** optional notes/reason for buy/sell, thesis, intended risk and review date.
3. **Portfolio timeline:** daily native-currency value and allocation snapshots, with explicit treatment of deposits, withdrawals and cash.
4. **Dividend tracking:** only when reliable dividend data and transaction semantics are available; distinguish declared, paid and estimated dividends.
5. **Benchmark comparison:** optional benchmark return comparison, clearly separated from portfolio return and currency effects.
6. **Risk budget:** show planned loss at current stops by currency and compare with a user-configurable risk budget. Do not recommend position sizing until methodology and assumptions are agreed.
7. **Alerts:** optional notifications for daily-close stop breaches, TP levels, stale data and concentration changes. No intraday promise while data is daily-close based.
8. **Scenario analysis:** user-adjustable price shocks and currency scenarios, clearly labelled as hypothetical and never saved as actual performance.
9. **Data quality centre:** list unsupported symbols, missing candles, manual prices, incomplete transaction history and FX freshness in one place.

Do not add beta screening, automated trading, broker integration or paid data feeds to the first dashboard release.

---

## 10. Delivery phases and acceptance criteria

Preserve all completed items in `docs/PLAN.md`. This document is a new UI workstream; it does not replace the existing calculation/deployment plan.

### UI-0 — Contract and data audit
- [x] Audit current Worker routing, Cloudflare Access JWT validation, same-origin mutation checks and no-store JSON response helper.
- [x] Audit the shared report callback: it exposes the typed ComputedReport after the existing Yahoo refresh, trailing-state update, monitoring-history persistence and deterministic calculations. Reuse this path rather than duplicating calculations.
- [x] Confirm calculation contract: ComputedReport contains positions (portfolio accounting, brackets, indicators, trailing state, freshness and management), per-currency summaries, per-currency stop-risk, concentration and completeness.
- [x] Initial audit found cash in settings.cash_usd / settings.cash_myr. UI-5 migrates current values into opening-balance rows in cash_movements; new deposits/withdrawals and trade settlement are ledger-backed. MMF NAV remains in holdings.manual_price.
- [x] Confirm monitoring tables: position_monitoring_history is dated per ticker/candle; position_trailing_state stores the current trailing watermark and stop. UI-5 adds portfolio_value_history for daily native-currency totals.
- [x] Confirm existing data limitations: Yahoo daily OHLC only, up to 12 eligible symbols refreshed per report invocation; manual fallback is undated; FX combined MYR is optional display-only; imported positions can have incomplete realised-P/L history.
- [x] Define initial typed dashboard contract: GET /api/dashboard returns { report: ComputedReport, fx: { rate, asOf, source, combinedMyr } | null, generatedAt }. It is read-only to the user but reuses the established report refresh/persistence pipeline.
- [x] Security decision: dashboard is Access-JWT authenticated and Cache-Control: no-store; it does not require a GET Origin header (browsers do not consistently send one for same-origin GET). All future mutation endpoints must require same-origin validation.
- [x] Confirm UI-1 will not add migrations or change portfolio/transaction records.
- **Status:** Audit complete. The initial dashboard contract is defined; chart, activity and mutation contracts remain deferred to their implementation phases.

### UI-1 — App shell and dashboard read path
- [x] Replace chat-first landing screen with mobile-first app shell and fixed bottom navigation.
- [x] Implement authenticated `GET /api/dashboard` using the shared report service and return the deterministic ComputedReport plus optional display-only FX data.
- [x] Build Overview cards, native-currency summaries, allocation and attention panel.
- [x] Add loading, empty, stale, incomplete and error states.
- [x] Keep Assistant accessible as a separate section and preserve session history.
- [ ] Validate mobile layout at 320–430px, iOS safe areas/keyboard, and desktop.
- **Acceptance:** user can open Sembang and understand the current portfolio without typing a command; no financial values are recomputed in browser.

### UI-2 — Holdings and position detail
- [x] Build responsive holdings cards with search and currency filter; desktop uses a two-column card layout.
- [x] Build position detail view and daily close chart from the existing Yahoo daily candle layer.
- [x] Plot average cost, effective stop, technical stop, TP1, TP2, persisted trailing stop and gain-lock floor.
- [x] Show dated historical monitoring levels from position_monitoring_history without fabricated dates.
- [x] Add chart legend toggles, 1M/3M/6M/1Y range selection, pointer-selected candle details and an exact-value data table.
- **Acceptance:** user can inspect every active position and understand its current risk/target levels without chat.

### UI-3 — Safe portfolio CRUD
- [x] Add authenticated read/write APIs with Access JWT and same-origin validation for every mutation.
- [x] Add create-position and metadata edit forms. Metadata edits cannot change ticker, currency, quantity or average cost.
- [x] Add buy/sell forms that use existing transaction accounting commands.
- [x] Add MMF NAV update form and endpoint.
- [x] Add audited cash movement capture for deposits, withdrawals, dividends, interest, fees and adjustments. Cash balances are derived from the signed ledger. Buy/sell settlements update cash atomically.
- [ ] Add import preview/confirm and export backup.
- [x] Add a review-and-confirm step and disable submission while a request is in flight.
- [x] Add server-side idempotency keys and a mutation audit trail to create, trade, metadata, NAV and cash movement mutation APIs. Production migrations/deployment and live retry verification remain open.
- [ ] Add constrained delete for zero-quantity draft positions with no transaction history; hard deletion of ledger-backed positions remains prohibited.
- **Acceptance:** UI actions reconcile exactly with the equivalent chat commands and existing Python/TypeScript accounting tests; no transaction history is lost.

### UI-4 — Activity and analysis
- [x] Add paginated transaction activity and position history using the transaction ledger and dated monitoring snapshots.
- [x] Show native-currency allocation and concentration analysis without combining USD and MYR accounting.
- [x] Show stop-risk coverage and scenarios separately by currency, including uncovered positions.
- [x] Add a data quality centre for unpriced positions, stale/undated observations, missing stop levels, manual fallback prices and incomplete realised-P/L history.
- **Acceptance:** every displayed data-quality flag and risk figure is derived from source records and the deterministic report; no browser-side financial calculation is introduced.

### UI-5 — Cash ledger and portfolio value timeline
- [x] Add migration 0007 for cash_movements and portfolio_value_history. Carry forward existing non-zero cash settings as opening balances; do not replay historical trades.
- [x] Record new buy/sell settlements as native-currency cash movements in the same D1 batch as holding and transaction updates.
- [x] Add audited, idempotent cash movement API and mobile review/confirm form for deposits, withdrawals, dividends, interest, fees and adjustments.
- [x] Derive report cash balances from the ledger. Keep the legacy /cash command as an adjustment entry rather than an untracked overwrite.
- [x] Record daily portfolio value snapshots by currency in weekday Cron. Store incomplete totals as gaps and label manual fallback prices/NAV as manual_data.
- [x] Add a Performance view with native-currency selector, value chart, net external flows and absolute value change excluding flows since the first complete baseline.
- [x] Add TypeScript and Python reference tests for cash-flow-adjusted history.
- [ ] Validate latest-main GitHub Actions, Wrangler dry-run and the new D1 migration in the established deployment workflow.
- [ ] Complete manual iPhone Safari QA and verify the first live Cron snapshot after deployment.
- **Acceptance:** cash balances reconcile to the ledger; buys reduce cash and sells increase it net of fees; portfolio history does not label contributions as gains or invent pre-activation values.

### Release gate
- [ ] All existing TypeScript and Python tests pass.
- [ ] Add API integration tests for auth, CSRF, validation, concurrency and accounting invariants.
- [ ] Add mobile interaction tests for forms, navigation, chart and modal behaviour.
- [ ] Verify Cloudflare build/deployment separately from GitHub CI.
- [ ] Run a read-only production reconciliation before any production mutation.
- [ ] Obtain explicit approval before importing or modifying live holdings.
- [ ] Update `docs/PLAN.md` and this file after each completed phase; record commit, CI result and production status separately.

---

## 11. Initial implementation order

Recommended order:
1. UI-0 contract/data audit.
2. UI-1 dashboard read path and app shell.
3. UI-2 holdings and TP/SL chart.
4. UI-3 safe CRUD and activity capture.
5. UI-4 deeper analysis and data quality.
6. UI-6 optional intelligence.

Do not start by rebuilding every page or adding all CRUD endpoints at once. First expose one trusted structured report API, then build the Overview against it. This proves the architecture while protecting the working portfolio engine.

## 12. Explicit non-goals and safeguards

- No automated broker orders, trade execution or broker credential storage.
- No paid market-data or charting dependency without explicit approval.
- No Gemini requirement for dashboard rendering or calculations.
- No combining USD and MYR accounting, weights, P/L or risk into an invented base-currency result.
- No silent overwrite of quantities, average costs, transaction history or cash history.
- No fabricated chart observations or historical stop/target levels.
- No replacing existing working calculations merely to make the UI implementation easier.


## 13. Mobile-first implementation status

- UI-0 data/API/security audit completed against the current main branch.
- UI-1 is the first implementation slice. The dashboard endpoint reuses the existing deterministic report pipeline through its typed report callback; Gemini is not called.
- The mobile viewport is the acceptance baseline. Desktop adaptation follows after mobile navigation, cards, chart and form interactions are usable.
- No live portfolio mutation or D1 schema migration is authorised by this UI workstream.

### UI-1 implementation notes

- Replaced the chat-first landing screen with Overview, Holdings, Analysis, Activity and Assistant sections. Mobile uses fixed bottom navigation with iOS safe-area padding; desktop uses a side navigation rail.
- Added GET /api/dashboard in src/index.ts. It requires Cloudflare Access JWT authentication, returns no-store JSON, and reuses executeCommand's existing report callback. The Worker does not call Gemini for dashboard rendering.
- The endpoint returns the deterministic ComputedReport, generated timestamp and optional Yahoo USD/MYR display-only estimate. FX failure does not suppress native-currency report data.
- Overview renders separate USD/MYR summary cards, optional combined MYR estimate, portfolio health counts, allocation bars, attention statuses and freshness information.
- Holdings renders mobile position cards with market value, P/L, freshness, management status and stop/TP1/TP2 levels. Search and currency filter are client-side presentation only.
- Analysis renders existing native-currency stop-risk and concentration results. Assistant retains the chat API and session history.
- Activity is deliberately a clearly labelled placeholder until a paginated activity API and cash-movement audit design are implemented. Position detail chart and CRUD are later phases.
- Allocation bars use native progress elements to remain compatible with the current restrictive Content Security Policy. No external charting dependency or inline style injection was added.
- No database migration, holdings mutation, transaction mutation or production data import was performed.
- Automated CI and manual iPhone visual validation are tracked separately. UI-1's visual acceptance remains open until checked on the deployed Worker at 320–430px and desktop.

### UI-1 automated validation

- GitHub Actions run 46489555516 passed on commit 0a58fb67655f79b5057080749183646db6a617a7.
- Passed npm audit, TypeScript build, Node syntax check for public/app.js, all Vitest tests (including dashboard API tests), Python reference tests and Wrangler deploy dry-run.
- An earlier test run caught an assertion comparing parsed JSON object identity; the test was corrected to compare the serialized report structurally, then the full validation passed.
- Cloudflare production deployment, live Access-authenticated dashboard response and iPhone visual QA remain unverified. Do not treat CI dry-run as a production deployment.

### UI-2 implementation notes

- Added authenticated GET /api/positions/:ticker/chart. It loads the selected holding, reuses the deterministic report path, fetches cached Yahoo daily candles, applies the existing indicator and bracket calculators server-side, reads the persisted trailing stop, and returns chart levels plus up to 60 dated monitoring snapshots.
- The selected ticker gets its own cached chart fetch even when it falls outside the report's first-12-symbol refresh batch. This allows inspection without changing the global report budget. The endpoint does not fabricate prior history or advance a separate trailing state for an out-of-batch ticker.
- The position detail view is a dedicated screen with a back action, responsive SVG daily-close chart, average cost, technical/effective stop, trailing stop, gain-lock and TP1/TP2 overlays, toggleable legend, range controls, selected candle OHLC-range details, accessible latest-candle table, indicator summary and dated monitoring history.
- MMF positions explicitly return chart_not_applicable rather than displaying a misleading equity price chart.
- Added position chart API tests for daily candles, server-calculated stop levels and MMF handling.
- GitHub Actions run 46490344437 passed on commit e8168c18d574b5114af1932d4d9e34d7419f32a6: npm audit, TypeScript build, JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run.
- Manual iPhone chart interaction, visual overflow checks and production deployment verification remain outstanding.
### UI-3 implementation notes

- Added POST /api/positions, POST /api/positions/:ticker/trades, PATCH /api/positions/:ticker, PUT /api/positions/:ticker/nav and GET /api/activity.
- Mutations require Cloudflare Access JWT authentication and same-origin Origin validation. The read-only activity endpoint requires Access authentication and no-store responses; GET does not depend on an Origin header.
- Create, buy, sell, metadata edit and MMF NAV actions are presented in a mobile bottom-sheet form with a review/confirm step. Buy/sell calls reuse the existing executeCommand accounting path; the browser never calculates weighted average cost or realised P/L.
- Added migration 0005_transaction_currency.sql. New buy/sell records store native currency. Existing transaction rows remain NULL because their historical currency cannot be safely inferred, especially after a position has closed or been recreated.
- Activity is paginated by transaction ID and displays currency only where it was recorded. It does not invent a currency for legacy records.
- Metadata editing is limited to name, Yahoo symbol and volatility class. It cannot overwrite quantity, average cost, ticker or currency. A full sell closes the holding through the existing command; there is no hard-delete UI for ledger-backed positions.
- Cash balance editing is deliberately withheld until a cash-movement ledger can distinguish deposits, withdrawals and transfers from investment performance. Import/export remains a later item.
- The review sheet warns the user to check Holdings and Activity before retrying after an ambiguous network failure. A server-side idempotency-key system and complete mutation audit trail are still outstanding.
- GitHub Actions run 46491883951 passed on commit 77810aec0614df9af1b0fbdb587211f3d0a75473: npm audit, TypeScript build, JavaScript syntax check, Vitest (including portfolio API and transaction-currency tests), Python reference tests and Wrangler deploy dry-run.
- Production migration application, Cloudflare deployment, live API verification and iPhone form/keyboard testing remain unverified.

### Final dashboard data polish

- The shared ComputedReport now carries each instrument's display name from D1. The dashboard holdings cards show ticker and instrument name, while calculations remain unchanged.
- Follow-up validation passed on commit `7e261a38f508cc387a5215b5932d62654eedffb4` (GitHub Actions run `46492414530`): npm audit, TypeScript build, public JavaScript syntax check, all Vitest tests, Python reference tests and Wrangler deploy dry-run.


### UI-3 mutation safety

- Added `portfolio_mutations` audit/idempotency storage in migration 0006. Each mutation is scoped to the authenticated Access subject and an idempotency key, with request hash, operation, ticker, request details, status and response snapshot.
- The Worker claims a unique key before executing a portfolio mutation. Identical retries replay the stored response, different payloads using the same key are rejected, and in-flight/abandoned claims cannot execute twice.
- The mobile confirm flow creates a UUID at confirmation and retains it after a network error so retrying the same action is safe. A new review generates a new key.
- Fail-closed behaviour: if audit storage is unavailable, the portfolio mutation is not run. If execution is interrupted after the claim, the record stays processing and needs reconciliation rather than risking a duplicate.
- Production migration/deployment is not verified. Manual iPhone retry testing remains outstanding.


### Frontend navigation selector hotfix

- Corrected all three collection iterations that mistakenly used the single-element `$()` helper: primary navigation buttons, chart range buttons and position-detail navigation buttons now use `$$()` (the array-returning `querySelectorAll` helper).
- The reported line-16 crash occurred during script initialisation and prevented navigation setup. The hotfix also addresses the same latent exception paths in chart range changes and opening a position detail screen.
- Static audit found no remaining single-element `$().forEach()` patterns in `public/app.js`. Automated CI and production deployment verification are pending.


### UI-4 implementation notes

- The Activity screen uses the Access-authenticated, no-store, cursor-paginated transaction API. It displays recorded currency only when the transaction row contains it; legacy NULL currency is labelled rather than inferred.
- Position detail displays the dated monitoring-history records returned by the chart API. Missing dates are not interpolated.
- Analysis uses the existing report's per-currency stop-risk coverage and concentration results. Allocation remains grouped by native currency; no USD/MYR aggregation is introduced.
- Added a Data Quality Centre to Analysis. It reports unpriced positions, stale or undated market observations, missing stop levels, manual fallback prices and positions whose transaction replay does not reconcile to current quantity/average cost. Each position row shows source, observation date and freshness. These flags are informational and do not alter accounting state.
- Added an app.js asset version query so browsers can fetch the updated navigation and UI code rather than reusing a stale cached script.
- No new D1 migration, production portfolio mutation, cash movement or import was performed.
- Latest GitHub Actions validation for the UI-4 commit is pending; Cloudflare deployment and manual iPhone visual verification remain separate release gates.


### UI-5 implementation notes

- Added migration 0007 to create cash_movements and portfolio_value_history. Existing non-zero settings.cash_usd and settings.cash_myr values are carried forward as opening-balance rows. Historical trades are deliberately not replayed into cash, because the opening balances already represent cash at activation time.
- The cash ledger supports signed movements: deposits, withdrawals, dividends, interest, fees, balance adjustments, opening balances and trade settlement. The UI supports deposits, withdrawals, dividends, interest, fees and signed balance adjustments.
- Buy cash settlement is -(quantity × price + fee); sell cash settlement is quantity × price − fee. The holding update, transaction row and cash movement are submitted in one D1 batch. Negative cash is allowed and flagged because the app does not know whether broker financing/settlement is involved; this tracker does not enforce buying power.
- The legacy /cash command now writes a balance-adjustment movement instead of overwriting an untracked settings value. Report and /holdings cash balances are derived from SUM(cash_movements.amount) by native currency.
- Added Access-authenticated GET/POST /api/cash-movements. POST requires same-origin validation and the existing server-side idempotency/audit mechanism.
- Added portfolio_value_history, one snapshot per currency and Malaysia-local date, persisted by the weekday 08:30 MYT Cron after the normal deterministic report. It stores total/invested value, cash, daily external flows, position counts and completeness.
- External flows are deposits, withdrawals and balance adjustments. Dividends, interest, fees and buy/sell settlement are not classified as external contributions. Adjusted change is latest total value minus first complete baseline value minus net external flows after baseline. This is an absolute amount, not TWR, IRR, CAGR or a percentage return.
- Incomplete valuations remain null/gaps. Snapshots using manual fallback prices or NAV are marked manual_data. No history is backfilled before activation, and dashboard refreshes do not create extra daily portfolio snapshots.
- Added GET /api/portfolio-history?currency=USD|MYR, TypeScript/Python reference implementations and tests, plus mobile-first Performance and Cash Ledger screens. The currency selector uses the array-returning DOM helper; a static audit found no single-element querySelector helper followed by forEach in public/app.js.
- USD and MYR history remains separate. No cross-currency performance aggregation is introduced.
- CI validation, Wrangler dry-run, Cloudflare production migration/deployment, first live Cron snapshot and manual iPhone Safari QA remain release gates. No production cash/holding/trade data was mutated during implementation.


---

## UI-6 — portable backup and safe position import

### Delivered

- Added Access-authenticated `GET /api/export`, returning a versioned JSON backup with holdings, transactions (including recorded currency), cash movements, supported settings, dated position monitoring history, trailing-stop state and portfolio value history.
- Backup files explicitly exclude chat conversations, Cloudflare Access credentials, API keys and mutation audit/idempotency records. The export is no-store and downloads as `sembang-portfolio-backup.json`.
- Added a mobile-first Backup & Import panel in Activity, with a downloadable CSV template, JSON backup export and CSV import preview.
- CSV schema: `ticker,name,asset_type,currency,yahoo_symbol,vol_class`. Import accepts up to 50 rows and validates ticker syntax, duplicate tickers, names, asset type, currency, Yahoo symbol and volatility class.
- Import is deliberately additive and creates zero-quantity position drafts only. It does not import quantity, average cost, prices, cash, trades or overwrite existing holdings. Users record purchases through the normal audited Buy flow after import, preserving the transaction and cash ledgers.
- Existing tickers and duplicates inside the same file are rejected. Preview is read-only; confirm revalidates conflicts, requires a same-origin Access-authenticated request and uses the existing server-side idempotency/audit mechanism. D1 batch inserts keep the accepted draft rows together.
- UI explicitly explains that this is not a full restore tool. The JSON backup is a portable archive for safekeeping, not an automatic restore payload. Full restore remains deferred until a safe, atomic, conflict-aware restore design can preserve ledger identities and history.

### Safety and limitations

- No hard delete, replace-all, overwrite or cash/trade replay is exposed.
- Importing a row creates a zero-quantity draft. It cannot change existing position quantity or average cost.
- Export contains financial records. Users should store the file privately and avoid sharing it publicly.
- No production portfolio data was imported or modified during implementation.

### Validation and release gates

- Added API tests for import preview validation, draft import confirmation and backup export shape/exclusions.
- Latest-main validation passed in GitHub Actions run [#46552176106](https://github.com/fizminho/chatbot/actions/runs/46552176106) for commit `f2c9fdedf28fabb509e2730cb952652f6291302b`: npm audit, TypeScript build, JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run.
- Cloudflare production deployment, production migration status (no new migration in UI-6), and manual iPhone Safari testing remain separate release gates.


---

## UI-7 — complete portfolio backup restoration

### Delivered

- Added a version-1 JSON backup restore preview and confirmation flow to Activity.
- Restore accepts only Sembang's own `sembang-portfolio-backup` format, schema version 1. It validates all record collections, numeric fields, unique row IDs/tickers, supported settings, allowed enum values and references from transactions/monitoring/trailing records back to known holdings.
- Preview displays backup creation time, incoming record counts and current live record counts before any write.
- Confirmation requires the exact phrase `RESTORE PORTFOLIO`. The user must select a JSON backup, review the replacement summary and type the phrase before the button becomes active.
- Restore preserves original transaction IDs, cash movement IDs, settings, monitoring history, trailing-stop state and portfolio value history. It replaces holdings and their related financial history together.
- All replacement deletes and inserts are submitted in one D1 batch. D1 batch transaction semantics ensure a failed statement rolls back the restore rather than leaving a partial portfolio.
- Restore uses the existing Access authentication, same-origin check, server-side audit and idempotency mechanism. A stable client request key is retained after an uncertain network result to prevent duplicate execution.
- Audit records and chat messages are deliberately retained. Access credentials, API keys and chat history are not part of the backup.
- Restore is limited to 5 MB and 750 rows per exported collection. Export rejects portfolios that exceed those supported limits instead of producing a backup the restore UI cannot accept.
- Full restore is intentionally a destructive replacement of portfolio records. The UI instructs the user to export a fresh backup first.

### Safety and validation

- No schema migration is required.
- Restore only supports the current version-1 backup schema and the three known portfolio settings (`base_currency`, `max_loss_pct`, `rr_min`).
- Restore does not import chat history, mutation audit/idempotency rows, secrets or legacy cash settings. Cash balances are reconstructed from the restored cash movement ledger.
- The restore batch is capped below 1,000 D1 statements. Insert statements are chunked to keep bind-variable counts small.
- No production restore or live portfolio mutation was performed during implementation.

### Release gates

- Added API tests for preview, invalid cross-references, explicit confirmation and single-batch restore.
- GitHub Actions validation passed in run [#46553628365](https://github.com/fizminho/chatbot/actions/runs/46553628365) for commit `7efdd3d876742c427ecd4029c18e3262dd3ebac3`: npm audit, TypeScript build, JavaScript syntax check, Vitest, Python tests and Wrangler deploy dry-run.
- Cloudflare production deployment and manual iPhone Safari QA remain separate release gates.


---

## UI-8 — release readiness and production diagnostics

### Delivered in source

- Added `GET /api/diagnostics`, protected by Cloudflare Access and marked no-store. It is a read-only D1 schema check.
- Checks required tables and critical columns for all application features delivered through UI-7: holdings, transactions, settings, chat, position monitoring, trailing state, mutation audit, cash movements and portfolio value history.
- Returns a concise `ready` / `incomplete` / `unavailable` status, Worker version, check timestamp and missing schema elements only. It never reads or returns portfolio records.
- Added `APP_VERSION = "ui8-readiness-20261201"` to `wrangler.toml`; `GET /health` exposes this version after deployment.
- Added automated coverage for a fully ready schema and a missing `transactions.currency` column. No writes or production mutations are part of the diagnostic path.

### Automated validation

- GitHub Actions run [#46554473482](https://github.com/fizminho/chatbot/actions/runs/46554473482) passed on code commit `9d4a99771976a78c7cc952bb29b96a78704dd024`: npm audit, TypeScript build, JavaScript syntax, all 128 Vitest tests, Python reference tests and Wrangler deploy dry-run.
- The first run exposed an overly strict nested-array test matcher. The assertion was corrected to use partial object matching, then the full workflow passed.

### Manual release checklist

1. Verify GitHub Actions passes on the latest main commit.
2. Verify Cloudflare Workers Builds deployed that exact commit. CI and Wrangler dry-run do not prove deployment.
3. Open `/health` and confirm `version: ui8-readiness-20261201`.
4. Sign in through Access, then open `/api/diagnostics`; require `status: ready`.
5. Confirm production schema includes migration 0005 transaction currency, 0006 mutation audit and 0007 cash ledger / portfolio history.
6. Export a fresh JSON backup and store it privately. Check backup preview counts. Never use the live portfolio as a restore test target.
7. On iPhone Safari, check all six bottom-nav destinations, scroll behaviour, chart range/level controls, buy/sell review sheets, cash movement forms, Activity pagination, Performance currency switching, CSV import preview and backup/restore preview.
8. Verify the first natural weekday Cron snapshot after deployment. No manual history backfill.

### Safety boundaries

- Diagnostics is read-only and Access-authenticated.
- No production migrations are manually triggered by this workstream. Existing deployment automation remains the migration owner.
- No live restore, import, trade, cash movement or portfolio edit is performed during release verification.
- Production deployment and manual iPhone QA remain unverified until separately observed and recorded.



---

## UI-9 — assistant reply rendering and copy action

### Delivered

- Corrected the inline Markdown matcher in `public/app.js`. The previous regular expression was over-escaped: it matched ordinary text spans rather than literal Markdown delimiters, and the renderer removed the first and last character from each match. This explains the missing first letters reported in the full report and shown in the iPhone screenshot.
- Assistant replies now include a **Copy all** action beneath the reply. It copies the complete original reply text, including tables and Markdown markers, rather than scraping the rendered DOM.
- Copy uses `navigator.clipboard.writeText` when available and a temporary textarea fallback otherwise. The button gives copied feedback; failures show a clear notification. The action is added by the shared message renderer, so it is also available for assistant messages restored from session history.
- Added mobile-first message-body sizing and copy-action styling. Static assets now use version `20261201-ui9` to avoid stale browser cache.

### Production and QA status

- UI-8 deployment was confirmed by the user: `/health` returned `ui8-readiness-20261201`.
- Production schema diagnostics were confirmed by the user: `status: ready`, with all nine required tables and critical columns ready.
- The user's first mobile report review identified the Markdown truncation bug. UI-9 corrects the root cause. GitHub Actions run [#46557505606](https://github.com/fizminho/chatbot/actions/runs/46557505606) passed npm audit, TypeScript build, JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run. Cloudflare deployment verification and a repeat iPhone Safari check remain open.
- No D1 migration or production portfolio data change was made.

---

## UI-10 — opportunity analysis and cash-aware buy/hold decision support

### User outcome

A user can enter a potential stock ticker and ask: “If I buy at the latest available price, what are the reference stop-loss and take-profit levels, and does this purchase fit my existing portfolio?” The workflow also supports reviewing an existing holding before adding more.

### Mobile-first screen

- Add a dedicated Opportunities destination while retaining Overview, Holdings, Analysis, Performance, Activity and Assistant.
- Candidate form fields: ticker, asset type, currency, Yahoo symbol, volatility class, planned quantity or planned spend, and optional fee. Keep inputs stacked on mobile with a review/analyse action.
- Result sections: market data and freshness; hypothetical entry reference; stop loss / TP1 / TP2; risk and reward per share; reward/risk; planned trade estimate; setup quality; portfolio fit; native-currency cash before/after; existing position impact when applicable.
- Show a chart with candidate close and proposed bracket levels using existing chart primitives where practical.
- For an already-held ticker, compare current holding management with the proposed additional purchase and show estimated post-purchase position weight and blended average cost only when source data supports it.
- Provide explicit reasons for Potential setup, Wait for better entry, Avoid adding risk, Hold / manage existing position, or Insufficient data. Labels are review outcomes, not trade orders.

### Calculation policy

- Use existing daily Yahoo Finance candles, indicators and deterministic bracket calculator. Hypothetical entry is the latest valid daily close, never an invented live price.
- Candidate bracket is independent of the user's existing average cost. The candidate reference close is used as hypothetical entry/cost reference only to reuse the current bracket engine; gain-lock fields are not presented as a candidate entry feature.
- Separate setup quality from portfolio fit. Evaluate freshness/completeness, ATR, support, resistance, reward/risk, rule-count signal and RSI; then evaluate native-currency cash, estimated spend, post-trade concentration and incremental stop-risk.
- Reuse the existing cash ledger as the only source of cash balances. Cash stays USD/MYR native; indicative FX conversion is never used for buying power or risk.
- Planned quantity mode estimates cash requirement including fee. Planned spend mode estimates quantity from latest close after fee. No broker lot-size or fractional-share assumptions are made.
- Missing inputs, incomplete prices, stale candles, unavailable brackets or incomplete portfolio valuation must be visible and may block a confident portfolio-fit result.

### Safety boundaries

- Opportunity analysis is read-only. It does not add a holding, create a transaction, move cash, change trailing state or place an order.
- No Gemini call is needed for deterministic TP/SL, sizing or portfolio fit. Narrative text must explain rule outputs and must not invent numbers.
- A separate explicit Buy action remains the only way to record a purchase after the user independently decides to proceed.
- No second cash balance or duplicate cash-management feature is introduced. Existing Activity cash ledger and cash movement controls remain authoritative.

### Implementation checklist

- [ ] Pure TypeScript calculation + Python reference/test harness.
- [ ] Access-authenticated, read-only API using Yahoo candles and existing portfolio/cash data.
- [ ] Mobile-first Opportunities UI and cash impact simulation.
- [ ] API/calculation tests for incomplete data, stale data, weak R/R, insufficient cash, concentration and currency separation.
- [ ] Update docs/PLAN.md after each completed implementation slice.
- [ ] GitHub Actions validation, deployment verification and iPhone Safari acceptance.


---

## UI-10 — implementation delivered; release QA pending

### Implemented

- Added pure deterministic calculations in `src/calc/opportunity.ts` and a Python reference/test harness. Sizing accepts either a proposed quantity or a proposed budget, adds the optional fee, and calculates estimated quantity/spend, remaining native-currency cash, potential loss at stop, potential gains at TP1/TP2, projected average cost and post-purchase concentration.
- Added Access-authenticated, same-origin `POST /api/opportunities/analyse`. It fetches Yahoo Finance daily candles, uses the existing indicator/bracket engines, reads current holdings and the existing cash ledger, and returns a no-store analysis response. It does not call the normal report pipeline, which can update trailing/monitoring state, and does not write to D1.
- Candidate entry reference is the latest valid Yahoo daily close, clearly dated in the exchange timezone. Freshness is checked; stale/unknown data withholds a confident setup verdict. Yahoo currency mismatches are rejected.
- Portfolio fit uses only the candidate's native currency. It includes current cash and same-currency holding market values; stale/unavailable valuations or more than 12 same-currency holdings produce an incomplete valuation rather than a guessed concentration result.
- Existing positions show their current management advice beside the hypothetical addition. The existing effective stop is the higher of its current technical stop and stored trailing stop. A breached effective stop results in an avoid-adding-risk outcome; a currently managed existing holding can return hold/manage-existing instead of treating it as a fresh buy.
- Added the mobile-first Opportunities destination and candidate form. It shows stop loss, TP1, TP2, reward/risk, RSI, ATR, signal, cash after purchase, estimated quantity/spend, stop loss amount, target gains, projected average cost and post-purchase position weight.
- Added USD/MYR available-cash cards and a shortcut to the existing cash-movement form. Existing cash ledger remains the single source of truth. No duplicate cash records or migration.
- Static asset version is `20261201-ui10`. Worker `APP_VERSION` is `ui10-opportunities-20261201`; after Cloudflare deployment, `/health` should report this version.

### Automated validation

- GitHub Actions run [#46560688272](https://github.com/fizminho/chatbot/actions/runs/46560688272) passed for commit `6236878b6ffdf26b1648b99a7534cc7d07acb3ba`: npm audit, TypeScript build, `node --check public/app.js`, Vitest, Python reference tests and Wrangler deploy dry-run.
- Opportunity API tests verify a valid daily-close analysis response and that no D1 write method is called. Calculation tests cover budget sizing, cash sufficiency, concentration, missing technical data and stale data.
- No D1 migration was added and no production portfolio data was changed.

### Remaining release gates

- Verify Cloudflare Workers Builds deploys the latest main commit. GitHub Actions and Wrangler dry-run are not proof of production deployment.
- On iPhone Safari, test opening Opportunities, entering a US ticker (for example NVDA with Yahoo symbol NVDA) and a Bursa ticker (for example 0480 with Yahoo symbol 0480.KL), switching quantity/budget sizing, checking TP/SL levels, reviewing cash impact and using Add cash.
- Confirm an existing ticker displays current management advice and that insufficient cash, stale data, incomplete valuation and concentration warnings are understandable.
- Confirm cash movements recorded from Opportunities refresh the same USD/MYR balances shown in Activity.

**Safety:** Opportunity analysis is hypothetical and read-only. It never creates a holding, transaction, cash movement or broker order. Latest daily close is not a live quote. Levels are educational formula outputs, not predictions or investment instructions.

## UI-13 — news resilience and holdings workflow (2 December 2026)

### Delivered in source
- **News 503 fix:** browser-style request headers, one retry after HTTP 429/5xx or network timeout, edge caching, Yahoo Finance RSS fallback and a 24-hour last-good headline cache, flagged "Cached" in the UI.
- **`GET /api/news[?ticker=]`:** Access-authenticated read-only endpoint over the existing news context. Ticker input is validated before any provider request.
- **Overview "Holdings news" panel and position "Recent news" panel:** per-ticker status (available, cached, unavailable), coverage count, retry control, https-only links, "Verify first" and wording-tone chips. Headlines never change stops, targets or quantities.
- **Holdings:** status filter (needs attention, stale/unpriced, active, drafts), sort (value, return %, weight, ticker, attention first), reset, result count and session-persisted preferences. Presentation only; no financial value is altered. Zero-quantity drafts have a distinct dashed style.
- **Navigation:** views are deep-linkable (`#holdings`, etc.), browser Back/Forward works, and the page title follows the view.
- **Freshness:** the dashboard re-checks when the app returns to the foreground after 10+ minutes.

### Validation
- `test/news-api.test.ts`, extended `test/news/*.test.ts`, `test/news-rss-aggregation.test.ts` and `test/ui-shell.test.js`.
- Browser smoke test (390px) covered news rendering, unsafe-link filtering, sort/filter, draft styling and Back navigation.
- GitHub Actions validation and production deployment remain release gates.

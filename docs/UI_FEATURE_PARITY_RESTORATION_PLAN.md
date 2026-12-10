# Sembang UI Feature-Parity Restoration Plan

> **Status:** P0.1–P3.1 are merged; P4.1 is the current responsive/accessibility phase.  
> **Target:** `main`  
> **Reference:** `before-merge` (historical UI snapshot)  
> **Purpose:** Restore valuable workflows from the previous Sembang interface in the current React frontend without reverting the frontend modernization or changing portfolio calculation semantics.

## 0.1 Implementation tracking

| Phase | Pull request | Status |
|---|---|---|
| UI-P0.1 | #259 | Merged |
| UI-P0.2 | #261 | Merged |
| UI-P0.3 | #262 | Merged |
| UI-P1.1 | #263 | Merged |
| UI-P1.2 | #264 | Merged |
| UI-P2.1 | #265 | Merged |
| UI-P2.2 | #266 | Merged |
| UI-P2.3 | #267 | Merged |
| UI-P3.1 | #268 | Merged |
| UI-P4.1 | #269 | This PR |

The PRs after P0.1 were stacked and merged sequentially in phase order. Each phase PR passed GitHub CI and Validate workflows before merge. P4.1 adds responsive/accessibility polish. Legacy DOM assets remain until authenticated production smoke checks and a final React feature inventory confirm parity.

## 1. Executive finding

The GitHub comparison shows that `before-merge` is an ancestor of `main`: it is 8 commits behind, with no commits unique to `before-merge`. The comparison from `before-merge` to `main` shows the frontend modernization and supporting API/workstream files were added on main.

Therefore, this is not a case where a newer feature branch simply needs to be merged. The previous interface in `public/index.html` and `public/app.js` is the feature reference. The current implementation is in `frontend/src/**`.

The previous interface has ten primary views: Overview, Holdings, Analysis, Opportunities, Movers, Performance, Position, Activity, Assistant and More. Its markup exposes detailed position, chart, research, basket, monitoring and data-management workflows. The current React navigation has twelve workspaces, and several old workflows have been rebuilt in simpler form or have not yet reached feature parity.

**Decision:** keep the React frontend as the only forward implementation. Rebuild missing workflows as React components using the current typed API modules and existing Worker endpoints. Do not restore the legacy DOM application or duplicate its business logic.

## 2. Comparison method and evidence

Reviewed on 2026-12-10:

- `before-merge:public/index.html` — previous navigation, view sections, forms and DOM feature hooks.
- `before-merge:public/app.js` — previous UI behaviour, event handlers and workflow functions.
- `main:frontend/src/App.tsx` — current React navigation and workspace composition.
- Main React workspaces: Dashboard, Analyser, Opportunities, HoldingsWorkspace, HoldingManager, ActivityWorkspace, CashWorkspace, PerformanceWorkspace, NewsWorkspace, ChatWorkspace, HistoricalResearchWorkspace, HistoricalSimulationWorkspace, PortfolioDataWorkspace and DiagnosticsWorkspace.
- Main workstream documentation: `docs/WORKSTREAM_B_STATUS.md` and `docs/WORKSTREAM_B_FRONTEND_MODERNIZATION.md`.

The previous `public/app.js` snapshot is approximately 97.7 KB. It contains dedicated behaviour for position detail, chart interaction, saved AI reviews, holding news, cash ledger, import/restore, Daily Losers V1/V2, basket evaluation and research progress. The current React frontend has separate workspaces for many of these domains, but the presence of a workspace does not by itself prove that every previous workflow is preserved.

This plan distinguishes:
- **Present:** a corresponding React workflow was found.
- **Partial / verify:** a related workspace exists, but the old workflow has been simplified, split or not fully verified.
- **Parity gap:** the old workflow has no clear equivalent in the reviewed React UI.

## 3. Feature inventory and parity gaps

> **Baseline note:** The tables in this section describe the pre-restoration audit snapshot. They are historical gap findings, not a live status report; use Section 0.1 and the merged phase PRs for implementation status.

### 3.1 Overview

| Previous capability | Current React location | Assessment |
|---|---|---|
| Portfolio value, native currency wallets and combined MYR view with FX completeness guard | `Dashboard.tsx` | Present; verify all former summary details and unavailable-data states |
| Portfolio health metrics, position attention list and allocation | `Dashboard.tsx` | Partial; previous dedicated attention and allocation panels need parity review |
| Persistent decision/review triggers on the overview | `DiagnosticsWorkspace.tsx` | Partial; trigger monitoring exists elsewhere, but overview visibility is missing |
| Holdings news summary and refresh | `NewsWorkspace.tsx` | Present in a dedicated workspace; overview summary is a parity gap |
| Dashboard refresh and freshness status | `Dashboard.tsx` | Present |

### 3.2 Holdings and position detail

| Previous capability | Current React location | Assessment |
|---|---|---|
| Search, currency/status filters, sorting, reset and draft/zero-quantity filtering | `HoldingsWorkspace.tsx` | Partial / verify; old list controls need explicit parity check |
| Add holding, edit metadata, manual NAV update and delete empty draft | `HoldingManager.tsx` | Present; verify confirmation and validation parity |
| Buy/sell transaction with fee estimate and confirmation | `HoldingsWorkspace.tsx` | Present; verify full before/after impact |
| Dedicated position detail view and return navigation | No dedicated equivalent identified | Parity gap |
| Position price chart, date-range controls, selected candle and chart legend | Previous position view | Parity gap |
| Position-specific bracket, stop/target levels, indicators and technical assessment | Analyser / HoldingsWorkspace | Partial; needs a single coherent position detail |
| Management decision, action label, review triggers and decision explanation | Diagnostics / Analyser | Partial; not consolidated into position detail |
| Position accounting and MMF-specific detail | HoldingsWorkspace / HoldingManager | Partial; verify all old accounting and MMF fields |
| Per-position research artifact and advice | Analyser | Partial; saved AI review exists, but structured research and advice parity needs checking |
| Saved per-holding AI analysis, provider/model metadata and refresh | `Analyser.tsx` | Present |
| Per-holding news and forced refresh | `Analyser.tsx` | Present |
| Position history and transaction history | HoldingsWorkspace | Partial; recent transactions exist, verify complete position history |
| Accumulation/add-more assessment | Opportunities | Partial; previous position-context workflow is not clearly integrated |

### 3.3 Analysis and research

| Previous capability | Current React location | Assessment |
|---|---|---|
| Portfolio risk and exposure summary | Analyser / Dashboard | Partial; verify risk metrics and coverage |
| Correlation and portfolio risk panel | No clearly equivalent dedicated panel found | Parity gap / verify API availability |
| Position concentration panel | No clearly equivalent dedicated panel found | Parity gap / verify API availability |
| Evidence/data quality centre with source and completeness details | Diagnostics / Analyser | Partial; needs a user-facing evidence centre |
| Daily Losers discovery separated by US and Bursa | `Opportunities.tsx` | Present |
| Single-ticker opportunity analysis, Yahoo symbol resolution, fees and combined-currency buying power | `Opportunities.tsx` | Present; verify full old result detail |
| Structured research record, technical levels and accumulation review | Opportunities | Partial |

### 3.4 Daily Losers and basket research

The previous Movers view exposed a broader research workflow than a simple decliner list.

| Previous capability | Current React location | Assessment |
|---|---|---|
| Independent US and Bursa refresh controls | `Opportunities.tsx` | Present |
| Separate market budgets and cached candidate lists | `Opportunities.tsx` | Present / verify persistence behaviour |
| V1 assessment of cached candidates | `Opportunities.tsx` | Present |
| V2 confirmed-stabilisation assessment and separate refresh | No matching control found in current Opportunities UI | Parity gap |
| V1/V2 side-by-side candidate verdicts and explanations | No matching complete comparison found | Parity gap |
| Per-market queue/progress, polling and batch status | Previous Movers view | Parity gap / verify backend endpoints |
| Shared basket budget, currency and maximum-name controls | Previous Movers view | Parity gap |
| Basket plan and cumulative portfolio/cash impact result | Previous Movers view | Parity gap |
| Loser evaluation history, baseline and outcome summary | Previous Movers view | Parity gap |
| Watchlist/re-evaluation visibility | Previous Movers view | Parity gap / verify backend support |

Do not recreate the old AI shortlist merely because it appeared in the previous UI. Use the current deterministic shortlist and the latest approved Daily Losers pipeline. The UI must not imply that a decliner is a buy candidate without passing the current analysis rules.

### 3.5 Performance, activity and cash

| Previous capability | Current React location | Assessment |
|---|---|---|
| Portfolio history chart and as-of information | `PerformanceWorkspace.tsx` | Present |
| Portfolio history snapshot table | Performance | Present / verify detail |
| Decision outcome performance and refresh | Performance | Present |
| Transaction/activity ledger with search and filters | `ActivityWorkspace.tsx` | Present / verify pagination and all old filters |
| Cash balances and cash movements | `CashWorkspace.tsx` | Present |
| Add cash movement workflow | Cash | Present / verify confirmation and validation |

### 3.6 Assistant, data tools and system tools

| Previous capability | Current React location | Assessment |
|---|---|---|
| AI chat, conversation context and prompt suggestions | `ChatWorkspace.tsx` | Present / verify copy-all, prompt suggestions and context behaviour |
| Export complete portfolio backup | `PortfolioDataWorkspace.tsx` | Present |
| Download import template | PortfolioData | Present / verify |
| Import CSV and preview before confirmation | PortfolioData | Present |
| Restore backup with explicit confirmation | PortfolioData | Present |
| Worker/database readiness and decision monitoring | `DiagnosticsWorkspace.tsx` | Present |
| Decision outcome backfill and trigger acknowledgement | Diagnostics | Present |

## 4. Restoration priorities

Prioritise user-facing portfolio management and decision workflows before cosmetic parity.

### P0 — Restore core position-management experience

1. Add a dedicated Position Detail route/workspace reachable from every holding row.
2. Bring together position accounting, current price/freshness, chart, bracket levels, indicators, deterministic management decision, review triggers, research artifact, saved AI analysis and position news.
3. Restore chart interaction: date ranges, selected candle details, legend and clear data-unavailable states.
4. Restore holding list search, currency/status filters, sorting and reset controls if any are absent from the current implementation.
5. Preserve the existing buy/sell confirmation and fee estimate. Show the complete trade impact preview before recording: cash effect, fee, average cost, realised/unrealised P/L and projected position quantity/value. Never place broker orders.

**Acceptance:** a user can move from portfolio overview to a holding, inspect the full evidence and accounting picture, review saved AI/news, and record a transaction through the existing confirmation flow without losing context.

### P1 — Restore analysis visibility

1. Restore the overview attention list and allocation visualisation.
2. Restore persistent review triggers to the overview as a compact summary, linking to Diagnostics for detail.
3. Build a clear Data Quality centre covering source, freshness, missing prices, incomplete history and FX completeness.
4. Restore portfolio risk, concentration and correlation panels only where current API data supports them. Explicitly show insufficient history or incomplete coverage rather than rendering zero.
5. Link each flagged risk item to the corresponding Position Detail.

**Acceptance:** the overview and Analysis workspace answer what needs attention, why the evidence is incomplete, and where portfolio risk is concentrated without conflating data quality with investment risk.

### P2 — Restore Daily Losers V2 and basket workflow

1. Add the V2 refresh action independently for US and Bursa.
2. Show V1 and V2 results separately, with explicit definitions and reasons for each verdict.
3. Restore market-specific queue progress and refresh status.
4. Restore the shared-budget basket planner with currency, maximum names, cumulative cash use, combined MYR buying-power impact and projected concentration.
5. Restore baseline/evaluation history and watchlist re-evaluation where supported by current API endpoints.
6. Preserve zero-qualified-candidate outcomes. Do not loosen liquidity, symbol identity, freshness, stabilisation or risk gates to fill a list.

**Acceptance:** US and Bursa can be researched independently; V1 and V2 are distinguishable; basket sizing uses one shared budget rather than granting the full budget to every candidate; missing FX or incomplete valuation withholds combined claims.

### P3 — Complete performance, activity and assistant parity

1. Verify performance chart ranges, snapshot detail, empty states and decision outcome sample-size warnings.
2. Verify activity filters, search, pagination and cash movement visibility.
3. Verify chat copy-all, current quick prompts, context routing and session continuity.
4. Verify backup/import/restore confirmations and recovery/error states on mobile.

**Acceptance:** all existing data-management workflows remain available and usable on mobile without weakening destructive-action confirmation.

### P4 — Polish and remove transitional duplication

1. Align responsive layout, navigation, empty/loading/error states and accessibility across workspaces.
2. Ensure every screen uses shared React components and typed API contracts.
3. Remove dead legacy UI assets only after route and feature parity is verified and production smoke tests pass.
4. Update screenshots/docs and the UI feature inventory.

**Acceptance:** no active route depends on the legacy DOM application; no duplicated calculation or API business logic exists in the frontend.

## 5. Implementation rules

- React frontend remains the single UI architecture. Do not copy the old `public/app.js` into the new app.
- Reuse existing `frontend/src/api/**` clients and `frontend/src/api/contracts.ts`. If an endpoint or response field is missing, add it additively and update its contract/tests.
- The Worker remains the source of truth for calculations, fees, portfolio accounting, combined-currency valuation, risk gates and opportunity verdicts. The frontend formats and presents returned values; it must not reimplement calculations.
- Preserve API response compatibility. Do not rename/remove existing `ComputedReport` or API fields as part of UI work.
- Combined USD + MYR values require complete valuation and validated fresh FX. Never silently add native currency amounts or substitute sleeve percentages for a combined portfolio claim.
- No trade execution, broker API, order placement or buy/sell instruction. Buy/sell forms only record user-confirmed portfolio ledger transactions.
- All destructive or financial ledger mutations require a review/confirmation step and clear result feedback.
- Use safe text rendering for untrusted news, ticker names and AI output. Validate external links before opening.
- Preserve mobile-first usability, keyboard access, labels, focus states and screen-reader status announcements.
- Keep UI parity changes separate from calculation/decision-engine behaviour changes.
- Add tests for every restored workflow: React component/UI tests, API contract tests and Worker endpoint tests where API behaviour changes.
- Use existing Python reference tests for pure calculations only; do not duplicate calculations in Python just to test UI rendering.
- Run `npm run build`, `npm test` and `python -m unittest discover -s python -p 'test_*.py'`; keep GitHub CI green.
- Run authenticated production smoke checks after deployment. An unauthenticated HTTP 302 behind Cloudflare Access verifies the access boundary only, not authenticated UI payloads.

## 6. Suggested PR sequence

| PR | Scope | Main files / areas |
|---|---|---|
| UI-P0.1 | Position detail shell, navigation and selected holding context | `frontend/src/App.tsx`, dashboard/holdings, new position workspace |
| UI-P0.2 | Chart, levels, indicators and deterministic decision panel | position workspace, research API/contracts |
| UI-P0.3 | Accounting, history, saved AI/news and transaction impact parity | position workspace, holdings, analyser, activity/trades |
| UI-P1.1 | Overview attention, allocation and review-trigger summary | Dashboard, dashboard API/contracts |
| UI-P1.2 | Data quality, risk, concentration and correlation presentation | Analyser, Diagnostics, research API/contracts |
| UI-P2.1 | Daily Losers V2 refresh and V1/V2 comparison | Opportunities, research API/contracts |
| UI-P2.2 | Shared-budget basket planner and cumulative portfolio-fit preview | Opportunities, research API/contracts |
| UI-P2.3 | Evaluation history, progress and watchlist presentation | Opportunities, research API/contracts |
| UI-P3.1 | Performance, activity, chat and data-tool parity audit/fixes | respective workspaces |
| UI-P4.1 | Responsive/accessibility polish and legacy cleanup | frontend shared components/styles, public assets |

Each PR should be small, independently testable and include screenshots or a short screen recording for the affected mobile and desktop workflows.

## 7. Definition of done

- [ ] Every feature in Section 3 has an explicit Present / Partial / Gap status verified against the running React UI.
- [ ] P0 position-detail workflow is complete before legacy position markup is retired.
- [ ] P1 risk and data-quality views distinguish missing evidence from zero risk.
- [ ] P2 Daily Losers V1/V2 and basket workflows use current server verdicts and shared-budget calculations.
- [ ] No calculations, fees or portfolio decisions are reimplemented in React.
- [ ] Combined currency values obey the validated-FX completeness rule.
- [ ] Buy/sell ledger mutations remain user-confirmed and read-only with respect to broker execution.
- [ ] Mobile, desktop, keyboard and error/empty/loading states are tested.
- [ ] Build, Vitest, Python reference tests and GitHub CI pass.
- [ ] Authenticated production smoke test passes after deployment.
- [ ] Legacy frontend assets are removed only after parity is demonstrated.

## 8. First implementation recommendation

UI-P0.1 through P3.1 have been implemented and merged. P4.1 completes responsive and accessibility polish. After this phase, run authenticated production smoke checks on mobile and desktop, review the React feature inventory against the baseline, then decide whether any legacy DOM assets can safely be retired. Do not remove assets solely because the phase PRs are merged.

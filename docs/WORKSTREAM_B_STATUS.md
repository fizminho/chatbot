# Workstream B: status against the agent migration guide

**Reference plan:** `docs/WORKSTREAM_B_AGENT_MIGRATION_GUIDE.md`
**Reported commit:** the Workstream B integration branch this document ships with.

This document records what is implemented, what is verified, and which gates remain open. It follows the guide's rule that the work is described as **in progress** until every gate, including an explicitly approved production cutover, has passed.

## Stage status

| Stage | State | Evidence |
|---|---|---|
| UI-0 Audit frontend and API contracts | Complete | `docs/WORKSTREAM_B_API_CONTRACT_INVENTORY.md` catalogues all 36 API routes plus `/health` with auth, origin, rate-limit and error conventions. Field-level read contracts live in `frontend/src/api/contracts.ts` with `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| UI-1 Vite and React foundation | Complete | `frontend/`, `tsconfig.frontend.json`, `vite.config.ts`; `npm run ui:build` builds to `dist/frontend`, outside `public/`, and both CI workflows build it. |
| UI-2 Shared design system | Complete | `frontend/src/components/ui.tsx` and `components.css`; `test/frontend-design-system.test.js`. |
| UI-3 Dashboard and Portfolio | Complete | Portfolio overview, holdings detail, trade ticket, activity, plus the holding-maintenance slice (create, edit metadata, MMF NAV, delete empty draft). `docs/WORKSTREAM_B_DASHBOARD_OVERVIEW.md`, `docs/WORKSTREAM_B_HOLDINGS_TRADING.md`. |
| UI-4 Analyser and Opportunities | Complete | Analyser, Daily Losers with independent US/Bursa caches, basket planning. `docs/WORKSTREAM_B_ANALYSER_OPPORTUNITIES.md`. |
| UI-5 AI Chat and News | Complete | Chat with the existing session key, portfolio news, saved per-holding analyses. Contracts in `frontend/src/api/assistant.ts` and `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| Supporting coverage | Complete | Activity, Cash, Performance (`docs/WORKSTREAM_B_ACTIVITY_CASH_PERFORMANCE.md`); Diagnostics, historical research, historical price simulation and Portfolio Data import/export/restore (`docs/WORKSTREAM_B_DIAGNOSTICS_RESEARCH_DATA.md`). |
| UI-6 Hono route structure | Complete | Every API route is an explicit Hono registration; `src/routes/api.ts` and all legacy dispatchers are deleted; `test/api-routing.test.ts` proves 36-route parity. `docs/WORKSTREAM_B_HONO_ROUTER.md`. |
| UI-7 Remove legacy frontend | **Not started — gated** | Requires explicit user approval for the production asset switch and legacy deletion. `public/` and the `./public` asset binding are untouched. |
| UI-8 Final production validation | **Partial** | Repository-level checks pass locally and in CI. The production-only checks (Access, D1/KV, scheduled jobs, health endpoint, authenticated smoke tests, browser and mobile runs against a deployed candidate) cannot be performed from this workstream without an approved deployment. |

## Screen and flow parity inventory

| Legacy flow | React replacement |
|---|---|
| Dashboard and portfolio summary | `frontend/src/dashboard/Dashboard.tsx` |
| Holdings list, detail, chart, analysis history | `HoldingsWorkspace.tsx`, `analyser/Analyser.tsx` |
| Create/edit/delete holding and NAV update | `dashboard/HoldingManager.tsx` (NAV limited to money market funds; deletion limited to empty drafts) |
| Buy/sell trade ticket, fees, confirmation | `HoldingsWorkspace.tsx`, `api/trades.ts` |
| Activity ledger, filters, pagination | `activity/ActivityWorkspace.tsx` |
| Cash balances and cash movements (including dividends) | `cash/CashWorkspace.tsx` |
| Performance and portfolio history | `performance/PerformanceWorkspace.tsx` |
| Analyser | `analyser/Analyser.tsx` |
| Opportunities, Daily Losers, basket planning | `opportunities/Opportunities.tsx` |
| AI Chat and chat history | `chat/ChatWorkspace.tsx` |
| Portfolio News and per-holding news | `news/NewsWorkspace.tsx` |
| Diagnostics, release readiness, decision outcomes and triggers | `diagnostics/DiagnosticsWorkspace.tsx` |
| Historical technical research | `research/HistoricalResearchWorkspace.tsx` |
| Historical price simulation | `research/HistoricalSimulationWorkspace.tsx` |
| Portfolio data, CSV import, backup export, restore | `data/PortfolioDataWorkspace.tsx` |

No legacy screen is left without a React replacement, and no flow was retired: retirement needs approval under UI-7.

## Verified at this commit

- `npm run build` (`tsc --noEmit`) — clean.
- `npm test` — full Vitest suite, all files and tests pass, including the route-parity, contract and frontend slices.
- `npm run ui:build` — frontend type-check and Vite production build into `dist/frontend`.
- `node --check` on the legacy browser modules — unchanged and still parseable, because they still ship.
- CI `ci.yml` and `validate.yml` both run the frontend build.

## Gates still open

1. **UI-7 cutover approval.** Switching the production asset binding from `./public` to the React build, then deleting legacy assets, needs explicit user approval. Until then `public/` remains the served application and the rollback path.
2. **UI-8 deployed validation.** Access authentication, same-origin enforcement, D1/KV connectivity, scheduled jobs, `/health`, authenticated API smoke tests, real browser runs and mobile viewport checks must be recorded against a specific deployed commit. These require a deployment that this workstream is not authorised to trigger.
3. **Release approval.** Deployment itself is outside Workstream B.

## Rollback procedure (prepared, not executed)

Until the cutover is executed, rollback is trivially the current state: `public/` is still served and `dist/frontend` is never deployed.

After an approved cutover, rollback is:

1. Revert the Worker asset configuration so the `ASSETS` binding serves `./public` again, keeping `public/app.js`, `public/index.html`, `public/styles.css` and `public/modules/*` in the tree.
2. Deploy that revert through the existing gated Cloudflare deployment workflow.
3. Confirm `/health` and one authenticated API smoke test, then load the legacy UI and verify dashboard, holdings and trade preview render.
4. Delete nothing until the revert has been verified in production.

The cutover must not delete `public/` in the same change that switches the asset binding: keeping both available is what makes step 1 a one-file revert.

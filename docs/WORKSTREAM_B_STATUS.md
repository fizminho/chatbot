# Workstream B: status against the agent migration guide

**Reference plan:** `docs/WORKSTREAM_B_AGENT_MIGRATION_GUIDE.md`
**Current candidate:** UI-7 React production asset cutover, branch `feat/ui7-react-production-cutover`.

This document records what is implemented, what is verified, and which gates remain open. Workstream B remains **in progress** until production validation and legacy retirement are complete.

## Stage status

| Stage | State | Evidence |
|---|---|---|
| UI-0 Audit frontend and API contracts | Complete | `docs/WORKSTREAM_B_API_CONTRACT_INVENTORY.md` catalogues all 36 API routes plus `/health` with auth, origin, rate-limit and error conventions. Field-level read contracts live in `frontend/src/api/contracts.ts` with `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| UI-1 Vite and React foundation | Complete | `frontend/`, `tsconfig.frontend.json`, `vite.config.ts`; `npm run ui:build` builds to `dist/frontend`, outside `public/`, and both CI workflows build it. |
| UI-2 Shared design system | Complete | `frontend/src/components/ui.tsx` and `components.css`; `test/frontend-design-system.test.js`. |
| UI-3 Dashboard and Portfolio | Complete | Portfolio overview, holdings detail, trade ticket, activity, plus holding maintenance. `docs/WORKSTREAM_B_DASHBOARD_OVERVIEW.md`, `docs/WORKSTREAM_B_HOLDINGS_TRADING.md`. |
| UI-4 Analyser and Opportunities | Complete | Analyser, Daily Losers with independent US/Bursa caches, basket planning. `docs/WORKSTREAM_B_ANALYSER_OPPORTUNITIES.md`. |
| UI-5 AI Chat and News | Complete | Chat with the existing session key, portfolio news, saved per-holding analyses. Contracts in `frontend/src/api/assistant.ts` and `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| Supporting coverage | Complete | Activity, Cash, Performance; Diagnostics, historical research, historical price simulation and Portfolio Data import/export/restore. |
| UI-6 Hono route structure | Complete | Every API route is an explicit Hono registration; `src/routes/api.ts` and legacy dispatchers are deleted; `test/api-routing.test.ts` proves 36-route parity. |
| UI-7 Remove legacy frontend | **In progress** | React production asset cutover is prepared in this candidate. `wrangler.toml` points at `dist/frontend`; deploy/dev scripts build the React assets first. Legacy `public/` files are deliberately retained for rollback until UI-8 validation confirms the React app is stable. |
| UI-8 Final production validation | **Pending cutover deployment** | Repository checks passed on the previous production commit. The candidate must be deployed and checked for Access, same-origin, D1/KV, cron, health, authenticated API, browser and mobile behaviour before legacy files are removed. |

## Screen and flow parity inventory

| Legacy flow | React replacement |
|---|---|
| Dashboard and portfolio summary | `frontend/src/dashboard/Dashboard.tsx` |
| Holdings list, detail, chart, analysis history | `HoldingsWorkspace.tsx`, `analyser/Analyser.tsx` |
| Create/edit/delete holding and NAV update | `dashboard/HoldingManager.tsx` |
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

No legacy screen or flow is being retired in this candidate. The old asset tree remains available until the new production app passes UI-8.

## Checks before cutover

- `npm run build` — TypeScript Worker build.
- `npm run ui:build` — React type-check and Vite production build into `dist/frontend`.
- `npm test` — full Vitest suite, including the UI-7 asset/build contract tests.
- `python -m unittest discover -s python -p 'test_*.py'` — Python reference suite.
- `npx wrangler --config ./wrangler.toml deploy --dry-run` — Worker/assets deployment dry run.

## UI-8 production validation checklist

Record the tested commit SHA and exact workflow/deployment IDs for each item:

- [ ] Production `/health` returns the expected healthy payload and deployment metadata.
- [ ] Cloudflare Access login protects the app and authenticated APIs.
- [ ] Same-origin checks and endpoint-specific rate limits remain enforced.
- [ ] D1 and KV are reachable; dashboard, holdings, activity, cash and saved analyses load.
- [ ] Scheduled jobs remain configured and a safe status/heartbeat check confirms operation.
- [ ] Authenticated API smoke tests cover dashboard, holdings, opportunities, news and chat.
- [ ] Browser smoke test covers every workspace and key mutations/previews.
- [ ] Mobile checks cover narrow iPhone and tablet widths, navigation, forms and tables.
- [ ] Security headers and production asset responses are correct.
- [ ] No critical regression; legacy rollback remains possible.

## Rollback

The old assets remain committed. To roll back the cutover, revert only the `[assets].directory` value in `wrangler.toml` to `./public`, then deploy through the existing production workflow. Verify `/health`, an authenticated API request, and legacy dashboard/holdings/trade-preview rendering. Do not delete legacy files until rollback is no longer required.

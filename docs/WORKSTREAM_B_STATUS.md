# Workstream B: status against the agent migration guide

**Reference plan:** `docs/WORKSTREAM_B_AGENT_MIGRATION_GUIDE.md`
**Current production candidate:** `main` at `ed71bb207d1b5d6e0d807957a780e1d26d745189`.

This document records implementation, deployment and production evidence separately. The React production cutover is live. Automated release gates and deployment passed; the remaining UI-8 items are live checks that require an authenticated production session or direct access to the deployed Worker.

## Stage status

| Stage | State | Evidence |
|---|---|---|
| UI-0 Audit frontend and API contracts | Complete | `docs/WORKSTREAM_B_API_CONTRACT_INVENTORY.md` catalogues all 36 API routes plus `/health` with auth, origin, rate-limit and error conventions. Field-level read contracts live in `frontend/src/api/contracts.ts` with `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| UI-1 Vite and React foundation | Complete | `frontend/`, `tsconfig.frontend.json`, `vite.config.ts`; `npm run ui:build` builds to `dist/frontend`, outside `public/`. |
| UI-2 Shared design system | Complete | `frontend/src/components/ui.tsx` and `components.css`; `test/frontend-design-system.test.js`. |
| UI-3 Dashboard and Portfolio | Complete | Portfolio overview, holdings detail, trade ticket, activity, plus holding maintenance. `docs/WORKSTREAM_B_DASHBOARD_OVERVIEW.md`, `docs/WORKSTREAM_B_HOLDINGS_TRADING.md`. |
| UI-4 Analyser and Opportunities | Complete | Analyser, Daily Losers with independent US/Bursa caches, basket planning. `docs/WORKSTREAM_B_ANALYSER_OPPORTUNITIES.md`. |
| UI-5 AI Chat and News | Complete | Chat with the existing session key, portfolio news, saved per-holding analyses. Contracts in `frontend/src/api/assistant.ts` and `docs/WORKSTREAM_B_READ_API_CONTRACTS.md`. |
| Supporting coverage | Complete | Activity, Cash, Performance; Diagnostics, historical research, historical price simulation and Portfolio Data import/export/restore. |
| UI-6 Hono route structure | Complete | Every API route is an explicit Hono registration; `src/routes/api.ts` and legacy dispatchers are deleted; `test/api-routing.test.ts` proves all 36 documented routes are registered once. |
| UI-7 React production cutover | **Complete** | Production assets now come from `dist/frontend`. PR #253 merged as `d7dae38f7090dc2006b0b450e66995c615cb5b77`; its production CI/deploy run #48502018667 passed. Legacy `public/` files remain in the repository but are not the deployed asset directory, preserving a straightforward rollback path. |
| UI-8 Final production validation | **Release automation and Access boundary verified; authenticated UI acceptance partially verified** | PR #254 fixed the production JSX runtime. Release run #48506576362 passed CI, deployment and the new post-deploy URL smoke test. The production app is confirmed working by the user. Cloudflare Access correctly blocks unauthenticated health, API and app-shell requests. Authenticated endpoint/asset checks still need an Access service token in GitHub Actions. |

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

The React app is the production UI. Legacy `public/` assets are retained only as a rollback source in the repository and are not included in the deployed `dist/frontend` asset bundle. Do not delete them until authenticated production and full workspace/mobile acceptance are recorded.

## Checks before cutover

- `npm run build` — TypeScript Worker build.
- `npm run ui:build` — React type-check and Vite production build into `dist/frontend`.
- `npm test` — full Vitest suite, including the UI-7 asset/build contract tests.
- `python -m unittest discover -s python -p 'test_*.py'` — Python reference suite.
- `npx wrangler --config ./wrangler.toml deploy --dry-run` — Worker/assets deployment dry run.

## UI-8 production validation checklist

**Release evidence**

- Tested production candidate: `ed71bb207d1b5d6e0d807957a780e1d26d745189`.
- UI-7 cutover production run: [#48502018667](https://github.com/fizminho/chatbot/actions/runs/48502018667), CI and Deploy jobs both successful.
- React runtime fix production run: [#48504413086](https://github.com/fizminho/chatbot/actions/runs/48504413086), CI and Deploy jobs both successful.
- Full Validate run: [#48504412939](https://github.com/fizminho/chatbot/actions/runs/48504412939), including npm audit, Worker build, React/Vite build, browser-module syntax checks, Vitest, Python unit tests, generated ICM checks and Wrangler dry-run.
- The production deployment job completed `npm run cf:deploy`; Wrangler reported no pending D1 migrations, uploaded the React asset bundle, and deployed Worker version `63ba927a-515a-472b-86cc-a28a39794586`.
- Deployment output confirmed the production `DB`, `CACHE`, `ASSETS` and version-metadata bindings plus all three configured cron schedules (`30 0 * * 1-5`, `30 9 * * 1-5`, `* * * * *`).
- Post-deploy smoke test in run #48506576362 reached production and confirmed `/health`, `/api/dashboard` and `/` all return HTTP 302 behind Cloudflare Access. This verifies the unauthenticated boundary, not the authenticated payloads.
- The user confirmed the production app works after the React JSX-runtime correction.
- The deployment run's Vitest suite passed 135 files / 859 tests; Validate also passed npm audit, TypeScript/React builds, Python unit tests, ICM checks and Wrangler dry-run.

**Automated checks passed on the release candidate**

- [x] Worker TypeScript build and React type-check/Vite production build.
- [x] Full Vitest suite, including all 36 API route-parity cases and Hono fallback behaviour.
- [x] Access boundary regression test rejects unauthenticated dashboard API reads.
- [x] Health payload, version metadata, no-store and baseline security-header contract tests.
- [x] Scheduled portfolio snapshot and Daily Losers cron dispatch contract tests.
- [x] Asset cutover contract confirms production serves `dist/frontend`, not `public/`.
- [x] Production JSX runtime regression test; no browser-global React dependency is expected.
- [x] Wrangler deployment dry-run and production deploy job.
- [x] Post-deploy production URL smoke test verifies the Access boundary: health, dashboard API and app shell all return HTTP 302 when no Access service token is supplied.

**Live checks still requiring authenticated production access or direct Worker observation**

- [ ] Add GitHub production-environment secrets `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` to enable authenticated health, dashboard API and React asset/security-header checks in the post-deploy smoke step. The current run intentionally skipped these authenticated checks because the secrets are not configured.
- [ ] Verify authenticated reads across dashboard, holdings, activity, cash, opportunities, news and chat. User confirmed the deployed app works, but the workflow did not inspect authenticated payloads.
- [ ] Record a live scheduled-job heartbeat/status, not only the deployed cron configuration and passing dispatch tests.
- [ ] Complete a workspace-by-workspace browser smoke test covering key previews and mutations.
- [ ] Complete narrow iPhone and tablet checks for navigation, forms, tables and touch interaction.

The live Access boundary is verified. The app itself is user-confirmed working. Do not claim authenticated endpoint payloads, live cron heartbeat or every workspace/mobile interaction as independently tested until those checks are recorded.

## Rollback

The old assets remain committed. To roll back the cutover, revert only the `[assets].directory` value in `wrangler.toml` to `./public`, then deploy through the existing production workflow. Verify `/health`, an authenticated API request, and legacy dashboard/holdings/trade-preview rendering. Do not delete legacy files until rollback is no longer required.

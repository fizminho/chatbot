# Workstream B: Agent Migration Guide

**Purpose:** Give coding agents an executable, unambiguous guide for completing the frontend and backend modernization of Sembang.

**Scope:** UI-0 through UI-8 only. This is a structural migration. It must remain separate from portfolio decision-engine, Daily Losers, accounting, AI-provider, market-data, and investment-rule changes.

**Repository:** `fizminho/chatbot`  
**Production app:** Cloudflare Worker `sembang`, currently serving the legacy frontend from `public/`.  
**Primary rule:** Preserve production behaviour and API compatibility while replacing the frontend and reorganising route registration in small, testable slices.

---

## 1. What we are changing

Sembang currently has a working browser application served by a Cloudflare Worker. The existing UI is primarily implemented in:

- `public/index.html`
- `public/app.js`
- `public/styles.css`
- `public/modules/*`

The Worker entry point is `src/index.ts`. Domain endpoint handlers live in `src/routes/*.ts`, with shared dispatch currently handled through the API routing layer. The app uses Cloudflare Workers, D1, KV, Cloudflare Access and the existing scheduled jobs.

Workstream B introduces:

1. A separate React + Vite frontend, initially built as an isolated preview.
2. A shared, mobile-first component and styling system.
3. React replacements for the existing user-facing workspaces.
4. A Hono-based HTTP route structure, introduced incrementally while reusing existing endpoint handlers.
5. A controlled cutover from the old frontend to the new frontend, followed by production validation.

This is **not** a redesign of Sembang's financial logic. It is not permission to change calculations, decision rules, AI behaviour, storage, authentication policy, API semantics, or scheduled jobs.

## 2. Non-negotiable compatibility rules

Every agent working on this stream must follow these rules.

### 2.1 Keep the runtime architecture

- Keep the Cloudflare Worker as the application server.
- Keep D1 and KV as the existing persistence/cache services.
- Do not add a separate Node/Express application server.
- Do not move secrets or private data into frontend code.
- Do not change Worker bindings, D1 schema, KV behaviour, cron schedules or deployment architecture as part of a UI migration.

### 2.2 Preserve the API contract

Unless a separately approved API change is explicitly requested, preserve:

- URL path and HTTP method.
- Query parameter names and interpretation.
- Request JSON shape and field casing.
- Response envelope, field names, nullability and data types.
- HTTP status codes and endpoint-specific error codes/messages.
- Cloudflare Access authentication behaviour.
- Same-origin checks and rate limiting.
- Cache and refresh semantics.
- Existing handling of missing, stale, partial or unavailable data.

Do not silently turn missing values into zero, empty arrays or fabricated defaults. Do not collapse distinct errors into a generic error. Do not add a new response wrapper.

The existing Worker handlers are the source of truth. Frontend TypeScript interfaces describe their existing payloads; they must not become a reason to alter the Worker payloads.

### 2.3 Keep domain behaviour out of this stream

Do not modify:

- Portfolio calculations, sizing, fees, accounting or currency conversion.
- Decision Engine, Daily Losers, opportunity ranking or verdict rules.
- Market-data providers, Yahoo symbol resolution or data freshness rules.
- AI prompts, model selection, news classification or analysis logic.
- D1 migrations, journals, portfolio records or scheduled research jobs.

If a migration uncovers a real defect in one of these areas, document it and create a separate task/PR. Do not bundle the fix into a frontend or route-structure PR.

### 2.4 Keep the legacy UI as rollback

Until UI-7 is explicitly approved and all parity gates pass:

- `public/index.html`, `public/app.js`, `public/styles.css` and `public/modules/*` remain available.
- The React app is built separately and must not accidentally replace the production asset directory.
- Do not delete or rename legacy assets.
- Do not change the production asset binding from `./public`.

## 3. Stage-by-stage migration plan

### UI-0: Audit frontend and API contracts

**Goal:** Know exactly what the current application does before replacing it.

Tasks:
- Inventory all screens, navigation, forms, actions, loading states, empty states and error states in the legacy UI.
- Inventory every API endpoint used by each screen.
- Record method, path, query parameters, request body, response fields, status codes and error cases.
- Record authentication, same-origin, rate-limit and cache behaviour.
- Add contract tests/fixtures for the endpoints needed by the next screen migration.

Deliverables:
- `docs/WORKSTREAM_B_API_CONTRACT_INVENTORY.md`
- Field-level contract documentation and tests, expanded screen by screen.
- A screen-to-endpoint compatibility map.

Important: the route inventory is not automatically a complete field-level contract. For each screen, inspect the actual endpoint handler and existing frontend consumer. Capture representative success and failure cases before wiring the React screen.

**Exit gate:** The next screen's required API behaviour is documented and testable. Unknown fields or behaviours must be marked unknown, not guessed.

### UI-1: Introduce Vite and React

**Goal:** Create a safe React development/build path without changing the live application.

Tasks:
- Add React, React DOM and Vite.
- Keep a dedicated frontend entry point and TypeScript configuration.
- Build the preview into a directory separate from `public/`, such as `dist/frontend/`.
- Keep existing Worker build, test and deploy commands working.
- Ensure the preview does not call production APIs or expose portfolio data during the foundation stage.

Deliverable:
- Isolated React/Vite shell and build command.

**Exit gate:** Frontend build succeeds independently; existing Worker build/tests/deploy configuration remains compatible; production still serves the legacy UI.

### UI-2: Build the shared design system

**Goal:** Reusable, accessible, mobile-first components before migrating individual screens.

Tasks:
- Define shared semantic colour, spacing, radius, typography and elevation tokens.
- Provide reusable buttons, cards, status badges, metric cards, section headings and empty states.
- Support keyboard focus, touch-friendly controls, reduced motion and narrow viewports.
- Keep financial data legible with clear labels and tabular numeric values.
- Pair status colours with text; never rely on colour alone.
- Keep unavailable, empty and unassessed states distinct.

Deliverable:
- Shared components in `frontend/src/components/` and shared styles/tokens.

**Exit gate:** Components are used by the preview, work on mobile widths, and have focused tests. Do not build a decorative component catalogue disconnected from actual screen needs.

### UI-3: Migrate Dashboard and Portfolio

**Goal:** Deliver the first useful React screens.

Migrate:
- Dashboard/portfolio overview.
- Holdings list and holding detail.
- Buy/sell trade ticket and relevant portfolio interactions.

Tasks:
- Build API adapters using the captured contracts.
- Preserve current user-visible fields, actions, validation, confirmation flows and errors.
- Preserve the current financial calculations and transaction semantics by calling the existing API.
- Test loading, success, empty, partial-data and error states.
- Test narrow mobile layouts and touch interaction.

Deliverable:
- Functional React Dashboard and Portfolio/holdings screens.

**Exit gate:** Screen-level parity tests pass against the documented API behaviour. No financial logic is reimplemented in the browser.

### UI-4: Migrate Analyser and Opportunities

**Goal:** Move research and candidate screens to React without changing research logic.

Migrate:
- Analyser.
- Opportunities, including Daily Losers and basket-planning views.

Tasks:
- Capture the complete request/response contracts for each screen.
- Reuse existing Worker endpoints and preserve their query/body shapes.
- Preserve refresh, cache, status, warning, verdict and unavailable-data behaviour.
- Keep deterministic calculations and decision rules on the Worker.
- Do not rank, filter or manufacture candidates in the React layer.

Deliverable:
- Functional React Analyser and Opportunities workspaces.

**Exit gate:** Existing research behaviour is represented accurately and tested. Any data limitation remains visible instead of being disguised as a negative or zero value.

### UI-5: Migrate AI Chat and News

**Goal:** Complete the main assistant-facing screens.

Migrate:
- AI Chat.
- Portfolio News.
- Saved per-holding analysis/history where currently supported.

Tasks:
- Preserve authentication, same-origin and rate-limit handling.
- Preserve chat request/response and error behaviour.
- Preserve ticker scoping, news refresh/cache behaviour and saved analysis records.
- Keep saved content visible when a refresh fails, where that is the existing behaviour.
- Render Worker-provided errors and messages without inventing a successful response.

Deliverable:
- Functional React Chat and News workspaces.

**Exit gate:** Chat, news and saved-analysis flows pass contract and interaction tests. No AI provider or prompt changes are included.

### UI-6: Introduce Hono route structure

**Goal:** Organise backend route registration while keeping every API contract unchanged.

This is a separate structural migration from the React screen work. It may be developed in parallel only when the shared API contract tests are stable.

Required sequence:
1. Introduce Hono at the Worker boundary while delegating API requests to the existing dispatcher.
2. Move one domain route group at a time into explicit Hono routes.
3. Reuse the existing endpoint handler functions. Do not rewrite their business logic.
4. Add route parity tests for each migrated method/path.
5. Remove the corresponding legacy dispatcher branch only after parity tests pass.
6. Continue until all API route groups have been accounted for.

Preserve:
- `GET /health` response and metadata.
- Original `Request` and `Env` passed to handlers.
- Cloudflare Access and route-specific auth checks.
- Same-origin checks, rate limits and endpoint validation.
- Unknown API response: JSON 404 with `{ "error": "not_found" }`.
- Non-API GET/HEAD static asset fallback through the Cloudflare `ASSETS` binding and `secureAsset`.
- Non-API unsupported methods returning the existing JSON 405 behaviour.
- Scheduled event handling.

Do not introduce global auth/CORS middleware unless tests prove it exactly preserves current per-route behaviour. Do not change endpoint paths, methods, response envelopes, financial calculations, D1/KV or cron behaviour.

**Exit gate:** Every API route is explicitly accounted for; route parity tests cover methods, paths, dynamic parameters, auth/error behaviour and fallback behaviour. No endpoint is accidentally lost or registered twice.

### UI-7: Remove legacy frontend

**Goal:** Retire the old frontend only after the React app has reached full parity.

Before removal:
- Every existing screen and user action has a React replacement or an explicitly approved retirement.
- All API contracts and screen-level tests pass.
- Mobile and desktop interaction checks pass.
- Authentication and security checks pass.
- Production asset routing is ready to serve the React build.
- Rollback procedure is documented and tested.
- There are no unexplained differences between old and new behaviour.

Then:
- Switch production asset serving to the approved React build using the intended Worker asset configuration.
- Verify the production app before removing old assets.
- Remove `public/app.js` and other legacy-only frontend files only after the cutover is confirmed stable.
- Keep only assets still required by the new app.

**Exit gate:** The React app is the production UI, all parity gates pass, and rollback remains possible through the documented release process. Never delete the old UI merely because a React screen exists.

### UI-8: Final production validation

**Goal:** Prove the migrated application works as a production system.

Run and record:
- Worker TypeScript/build checks.
- Full Vitest suite.
- Frontend build and frontend tests.
- Python reference tests where applicable.
- API contract and route parity tests.
- Browser smoke tests for all migrated workspaces.
- Mobile viewport checks, including narrow screens.
- Cloudflare Access/authentication and same-origin checks.
- Security checks and production asset/header checks.
- D1/KV connectivity and existing scheduled-job smoke checks.
- Production health endpoint and authenticated API smoke tests.
- Regression checks for portfolio, trades, cash, news, chat and opportunities.

Use GitHub Actions/workflows for repeatable tests where possible. A green build alone is not production validation. Record the tested commit SHA, workflow runs, environment, results and any known limitations.

**Exit gate:** All required checks pass against the candidate production commit, with no unresolved critical regression. Deployment requires explicit release approval.

---

## 4. Current implementation map (10 December 2026 audit)

The following PRs were found open and unmerged during the audit. Treat this as a snapshot, not a guarantee of their current status. Recheck GitHub before acting.

### UI-0 to UI-2 and UI-3/4/5

| PR | Current purpose | Stage |
|---|---|---|
| #231 | Isolated React/Vite foundation | UI-1 |
| #232 | Existing API route/auth inventory | UI-0 |
| #233 | Dashboard/news read contracts and tests | UI-0 |
| #234 | Shared mobile-first design system | UI-2 |
| #235 | React Dashboard/portfolio overview | UI-3 |
| #236 | React holdings detail and trade ticket | UI-3 |
| #237 | React Analyser and Opportunities | UI-4 |
| #238 | React AI Chat and portfolio News | UI-5 |
| #239 | React Activity, Cash and Performance workspaces | Supporting portfolio coverage |
| #240 | React Diagnostics, Research and Portfolio Data workspaces | Supporting tools/research coverage |

PR #239 and #240 extend the React migration to existing app areas beyond the core screen names in the stage table. Do not omit these screens from the UI-7 parity inventory.

### UI-6

| PR | Current purpose |
|---|---|
| #241 | Introduce Hono at the Worker boundary while retaining the legacy dispatcher |
| #242 | Move portfolio endpoints to explicit Hono routes |
| #243 | Move opportunities endpoints to explicit Hono routes |

These PRs represent a partial Hono migration, not proof that every API route group is migrated.

### Branch dependency warning

The UI migration PRs were created as a stacked sequence. The audited base relationships were:

- #231 targets `main`.
- #232 targets `main` and is independent.
- #233 targets the #231 branch.
- #234 targets the #233 branch.
- #235 targets the #234 branch.
- #236 targets the #235 branch.
- #237 targets the #236 branch.
- #238 targets the #237 branch.
- #239 targets the #238 branch.
- #240 targets the #239 branch.
- #241 targets the #240 branch.
- #242 targets the #241 branch.
- #243 targets the #242 branch.

Before merging or retargeting any PR, inspect its current base/head, diff and CI. Do not merge a child PR before its parent changes are available in the target branch. The intended dependency order is #231, then #233 through #243 in sequence; #232 can be integrated independently. Re-evaluate this order against live GitHub state.

Other open PRs for Daily Losers, research logic or portfolio decision behaviour are outside this workstream and must not be included just because they are open at the same time.

## 5. Required agent workflow for every PR

For each stage or migration slice:

1. **Refresh repository state.** Check the current default branch, open PRs, branch bases, latest commits and workflow results. This guide's status table may be stale.
2. **Read the relevant source.** Inspect the legacy screen, Worker endpoint handler, route dispatcher, tests and current React adapter before editing.
3. **State the boundary.** List the exact screens/files/endpoints being changed and explicitly list what must not change.
4. **Write/extend tests first where practical.** Contract and parity tests should fail if a path, method, payload, response field, status code, auth rule or fallback behaviour changes.
5. **Implement one bounded slice.** Avoid broad rewrites and unrelated cleanup.
6. **Run checks.** At minimum run the relevant frontend tests, Worker build and full test suite. Run Python tests if Python reference behaviour is touched.
7. **Inspect the diff.** Look for changed API semantics, domain logic, secrets, public asset configuration, migrations, cron changes and unrelated files.
8. **Document results.** Update the stage documentation with what changed, tests run, commit/PR references, limitations and next stage.
9. **Open/update a PR.** Include scope, compatibility guarantees, tests and rollback notes. Keep stacked PR base relationships correct.
10. **Stop before merge/deploy.** Do not merge, deploy, change production assets or delete the legacy UI without explicit user approval.

## 6. Screen/API parity checklist

Maintain a checklist for every legacy screen and user flow. At minimum include:

- Dashboard and portfolio summary.
- Holdings list, holding detail, chart and analysis history.
- Create/edit/delete holding and NAV update.
- Buy/sell trade ticket, fees and confirmation.
- Activity ledger and filters/pagination.
- Cash balances and cash movements.
- Performance and portfolio history.
- Analyser.
- Opportunities and Daily Losers.
- Basket planning.
- AI Chat and chat history.
- Portfolio News and per-holding news.
- Diagnostics and release readiness.
- Historical research.
- Portfolio data, import/export and backup/restore.
- Decision triggers and outcome views, if exposed by the existing UI.

For each flow, verify:
- Initial/loading state.
- Success state.
- Empty state.
- Partial or unavailable data state.
- Validation failure.
- Authentication/authorization failure.
- Rate-limit or provider failure where applicable.
- Refresh/retry behaviour.
- Mobile layout and keyboard/touch interaction.

A screen is not complete merely because it renders. All existing actions and meaningful states must be covered.

## 7. Definition of complete

Workstream B is complete only when all of the following are true:

- UI-0 API and screen inventory is complete enough to cover every existing user flow.
- UI-1 React/Vite build is integrated without breaking Worker builds.
- UI-2 shared design system is used consistently and passes accessibility/responsive checks.
- UI-3, UI-4 and UI-5 screens have functional parity and contract tests.
- UI-6 has migrated every API route group with route parity and unchanged handler behaviour.
- UI-7 has switched production to React and retired legacy assets only after parity.
- UI-8 production validation is recorded against the release candidate.
- No unrelated decision-engine or portfolio behaviour has been changed.
- The user has explicitly approved any production cutover/deployment.

Until then, describe the work as **in progress**, and identify the exact stages and gates still outstanding.

## 8. Agent handoff instruction

When asked to continue this workstream, first report the latest GitHub state and identify the earliest incomplete stage. Continue from that stage only. Do not restart completed work, assume old PR status is current, skip dependency order, or jump to legacy deletion. Keep Workstream B structural and behaviour-preserving.

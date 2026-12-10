# Workstream B: API contract inventory

**Baseline:** `main` at the time this inventory was prepared  
**Purpose:** establish the existing Worker API boundary before React screen migration. This document is descriptive only. It does not change runtime behaviour.

## Architecture and compatibility boundary

- Cloudflare Worker entry point: `src/index.ts`.
- API dispatch: every route below is registered explicitly with Hono in `src/worker-app.ts` through the domain registration modules (`assistant-hono.ts`, `decision-hono.ts`, `research-hono.ts`, `portfolio.ts`, `opportunity-hono.ts`). The former `src/routes/api.ts` fallback dispatcher has been removed; see `docs/WORKSTREAM_B_HONO_ROUTER.md`.
- Domain handlers remain in `src/routes/*.ts`. Hono owns route selection only; the handler functions below are unchanged.
- The current production frontend remains `public/index.html`, `public/app.js`, and `public/modules/*`.
- All API routes listed below are dispatched on the same origin. Unknown `/api/*` paths return JSON `{ "error": "not_found" }` with HTTP 404.
- The `GET /health` endpoint is handled before API dispatch and does not use the route-level Access middleware.

## Route catalogue

All routes in this table call `requireAccess(request, env)` in their endpoint handler, unless explicitly noted. A missing or invalid Cloudflare Access JWT is rejected before protected data is returned.

| Method | Path | Domain handler | Notes |
|---|---|---|---|
| GET | `/health` | Worker health handler | Public deployment/version status; not Access-gated in Worker code. |
| POST | `/api/simulations/historical` | `historicalSimulationEndpoint` | Historical simulation request. |
| POST | `/api/research/historical-universe` | `historicalUniverseResearchEndpoint` | Historical universe research request. |
| GET | `/api/diagnostics` | `releaseReadinessEndpoint` | Release/readiness diagnostics. |
| GET | `/api/decision-outcomes/readiness` | `decisionOutcomesReadinessEndpoint` | Decision outcome readiness. |
| GET | `/api/decision-outcomes/evaluation` | `decisionOutcomesEvaluationEndpoint` | Decision outcome evaluation. |
| POST | `/api/decision-outcomes/backfill` | `runDecisionOutcomesBackfillNowEndpoint` | Starts decision outcome backfill. |
| GET | `/api/decision-triggers` | `decisionTriggersEndpoint` | Reads decision triggers. |
| POST | `/api/decision-triggers/ack` | `acknowledgeDecisionTriggersEndpoint` | Acknowledges decision triggers. |
| POST | `/api/chat` | `chatEndpoint` | Same-origin check, Access authentication, then per-subject rate limit. |
| GET | `/api/history` | `historyEndpoint` | Chat history/context endpoint. |
| GET | `/api/dashboard` | `dashboardEndpoint` | Portfolio dashboard/report payload. |
| GET | `/api/news` | `newsEndpoint` | News discovery endpoint. |
| GET | `/api/positions/:ticker/analyses` | `holdingAnalysesEndpoint` | Reads saved analysis for one holding. |
| POST | `/api/positions/:ticker/analyse` | `createHoldingAnalysisEndpoint` | Creates/saves analysis for one holding; rate-limited. |
| GET | `/api/opportunities/losers` | `opportunityLosersEndpoint` | Loser-list data; query selects market and related filters. |
| POST | `/api/opportunities/losers/plan` | `planLosersBasketEndpoint` | Plans a hypothetical basket. |
| GET | `/api/opportunities/losers/queue-status` | `loserBaselineQueueStatusEndpoint` | Research queue status. |
| POST | `/api/opportunities/losers/run-research` | `runLoserBaselineResearchNow` | Runs queued baseline research. |
| GET | `/api/opportunities/losers/evaluation` | `losersEvaluationEndpoint` | Evaluates loser-list outcomes. |
| POST | `/api/opportunities/analyse` | `opportunityAnalysisEndpoint` | Analyses a hypothetical opportunity. |
| POST | `/api/fees/estimate` | `estimateTradeFeesEndpoint` | Estimates trade fees. |
| GET | `/api/export` | `exportBackupEndpoint` | Exports portfolio backup. |
| POST | `/api/restore/preview` | `restorePreviewEndpoint` | Validates/previews a restore payload. |
| POST | `/api/restore/confirm` | `restoreConfirmEndpoint` | Confirms a portfolio restore. |
| POST | `/api/import/preview` | `previewImportEndpoint` | Previews CSV import. |
| POST | `/api/import/confirm` | `confirmImportEndpoint` | Confirms CSV import. |
| GET | `/api/activity` | `activityEndpoint` | Activity ledger; supports pagination/filter query parameters. |
| GET | `/api/cash-movements` | `cashMovementsEndpoint` | Reads cash ledger/balances. |
| POST | `/api/cash-movements` | `createCashMovementEndpoint` | Creates a cash movement. |
| GET | `/api/portfolio-history` | `portfolioHistoryEndpoint` | Portfolio history; frontend supplies a currency query. |
| POST | `/api/positions` | `createPositionEndpoint` | Creates a position. |
| POST | `/api/positions/:ticker/trades` | `tradePositionEndpoint` | Records a buy/sell transaction. |
| PUT | `/api/positions/:ticker/nav` | `updatePositionNavEndpoint` | Updates manual NAV. |
| PATCH | `/api/positions/:ticker` | `updatePositionMetadataEndpoint` | Updates position metadata. |
| DELETE | `/api/positions/:ticker` | `deletePositionEndpoint` | Deletes a position. |
| GET | `/api/positions/:ticker/chart` | `positionChartEndpoint` | Reads chart/price history for a holding. |

## Authentication, origin and rate-limit behaviour

### Cloudflare Access

- `requireAccess` first checks that `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are configured.
- If Access is not configured, protected endpoints return HTTP 503 with `{ "error": "authentication_not_configured" }`.
- The Worker verifies `Cf-Access-Jwt-Assertion` against the issuer's Access JWKS, expected issuer, audience, and RS256 algorithm.
- Missing/invalid JWT returns HTTP 401 with `{ "error": "unauthorized" }`.
- Endpoint handlers perform this check individually. Keep it in place during UI migration; same-origin requests do not replace Access authentication.

### Same-origin and chat throttling

- `POST /api/chat` additionally rejects a failed same-origin check with HTTP 403 and `{ "error": "invalid_origin" }`.
- Chat and holding-analysis creation use the per-subject rate limiter. The current limit is 30 requests per hour.
- If rate-limit storage is missing, the response is HTTP 503 with `rate_limit_storage_not_configured`.
- When the limit is exceeded, the response is HTTP 429 with `rate_limit_exceeded`.
- If the atomic rate-limit operation fails, it fails closed with HTTP 503 and `rate_limit_unavailable`.

## Response and error conventions

- The shared `json()` helper serializes JSON with `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, and `X-Content-Type-Options: nosniff`.
- The Worker returns HTTP 404 with `{ "error": "not_found" }` for unmatched `/api/*` paths.
- Non-GET/HEAD requests that do not match an API route return HTTP 405 with `{ "error": "method_not_allowed" }`.
- Dynamic ticker path segments are URI-decoded. Decode failures return HTTP 400 with `{ "error": "invalid_ticker" }`.
- Endpoint-specific validation and error payloads remain owned by the existing handlers. Do not normalize or rename these errors in the new frontend adapter.

## Frontend-observed query usage

The current browser application calls or constructs requests for these paths (including dynamic routes):
- `/api/dashboard`, `/api/news`, `/api/history`, `/api/chat`
- `/api/fees/estimate`
- `/api/activity` (including `limit`, `ticker`, and pagination/filter usage)
- `/api/cash-movements` (including `limit`)
- `/api/portfolio-history?currency=...`
- `/api/positions/:ticker` subroutes for chart, analyses, analyse, trades, NAV, metadata and delete
- `/api/opportunities/losers?market=...`, `/api/opportunities/losers/plan`, `/api/opportunities/losers/queue-status`, `/api/opportunities/losers/run-research`, `/api/opportunities/losers/evaluation`, `/api/opportunities/analyse`
- `/api/export`, `/api/restore/preview`, `/api/restore/confirm`, `/api/import/preview`, `/api/import/confirm`

## Contract capture status and migration rules

This is the route/auth inventory, not yet a complete field-by-field schema. Request body fields, response JSON fields, status codes for every handler branch, and representative success/error fixtures must be extracted from the endpoint implementations and existing frontend consumers before each screen is migrated.

Required next steps:
1. Add typed request/response contract definitions or fixture-backed schemas without changing the Worker runtime payloads.
2. Capture representative success, validation failure, missing-data, and authentication responses for each screen's endpoints.
3. Add contract tests against the existing handlers/dispatcher.
4. Build a frontend API adapter that preserves paths, methods, headers, payloads, response fields, and error semantics exactly.
5. Migrate screens only after their adapter contracts and parity tests pass.

Do not introduce Hono, rename endpoints, alter payload casing, combine separate wallet balances, or change any portfolio/decision calculations as part of contract capture.

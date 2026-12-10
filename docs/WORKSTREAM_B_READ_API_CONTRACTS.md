# Workstream B: Field-level read API contracts

This document records the first frontend read-contract slice. The Worker remains the source of truth; the frontend types are descriptions of existing payloads, not a new transport format.

## Dashboard

**Endpoint:** `GET /api/dashboard`  
**Success:** HTTP 200  
**Frontend type:** `DashboardResponse` in `frontend/src/api/contracts.ts`  
**Worker contract tests:** `test/dashboard.test.ts`

Exact top-level envelope:

| Field | Type | Meaning |
|---|---|---|
| `generatedAt` | string | Timestamp from the deterministic portfolio report. |
| `report` | `ComputedReport` | Existing complete report object. Frontend imports the Worker type rather than maintaining a divergent copy. |
| `fx` | object or null | Display-only FX aggregation. |

When available, `fx` has exactly these fields:

| Field | Type |
|---|---|
| `rate` | number |
| `asOf` | string |
| `source` | `"yahoo" | "cache"` |
| `combinedMyr` | number or null |

If FX retrieval fails, the endpoint still returns HTTP 200 with the native-currency report and `fx: null`. The UI must not treat a missing FX value as zero or manufacture a combined MYR figure.

## Portfolio news

**Endpoint:** `GET /api/news`  
**Optional query:** `ticker` scopes the response to one holding; `refresh=1` bypasses the short-lived news cache.  
**Success:** HTTP 200  
**Frontend type:** `NewsResponse` in `frontend/src/api/contracts.ts`  
**Worker contract tests:** `test/news-api.test.ts`

Exact top-level envelope:

| Field | Type |
|---|---|
| `generatedAt` | string |
| `news` | `PortfolioNewsContext` |

The `news` object has these fields:

| Field | Type |
|---|---|
| `provider` | string union supplied by the Worker |
| `retrievedAt` | string |
| `coverage` | object: `requested`, `successful`, `unavailableTickers`, `partialTickers` |
| `positions` | array of per-holding news records |
| `limitations` | string array |

Per-holding records carry `ticker`, `name`, `newsStatus`, `articles`, and optional `retrievalError`. Classified article fields are defined by the Worker `ClassifiedNewsArticle` type. The frontend imports `PortfolioNewsContext` directly.

Known errors include `invalid_ticker` (400), `database_not_configured` (503), `news_unavailable` (500 when no report is produced), and `news_unavailable` (502 when retrieval/classification fails). Preserve the HTTP status and the returned `error`/optional `message`; do not collapse these into an empty news list.

## Saved per-holding AI analysis

**Read endpoint:** `GET /api/positions/:ticker/analyses`  
**Create endpoint:** `POST /api/positions/:ticker/analyse`  
**Read success:** HTTP 200  
**Create success:** HTTP 201  
**Frontend types:** `HoldingAnalysesResponse`, `CreateHoldingAnalysisResponse`, and `HoldingAnalysisRecord` in `frontend/src/api/contracts.ts`  
**Worker contract tests:** `test/holding-analysis-api.test.ts`

Read response envelope:

| Field | Type |
|---|---|
| `ticker` | string, upper-case normalized |
| `analyses` | array of saved analysis records |

Create response envelope contains one `analysis` object. The record fields are:

- `id`, `ticker`, `createdAt`
- `provider`, `model`, `promptVersion`
- `reportGeneratedAt`, `newsRetrievedAt`
- `newsSnapshot`, `decision`, `text`

`promptVersion` is nullable in the saved-history response. `newsSnapshot` and `decision` are retained as structured JSON values and must not be flattened into display strings by the API adapter.

Known error codes include `invalid_origin` (403), `unauthorized` (401), `database_not_configured` (503), `ai_not_configured` (503), `position_not_found` (404), `analysis_not_applicable` (422), `empty_position` (422), `ai_analysis_unavailable` (503), and `holding_analysis_failed` (502). The UI should render the Worker-provided message when present and keep existing saved records visible if a refresh fails.

## Contract implementation rules

- Keep the existing URL paths, HTTP methods, query parameter names, JSON casing and status codes.
- Do not add a response wrapper, rename fields, coerce null to zero, or silently replace missing fields with defaults.
- Keep the `ComputedReport` and `PortfolioNewsContext` definitions imported from the Worker source to prevent duplicate domain models.
- `ApiError` is intentionally permissive because endpoint errors are not yet unified. `isApiError` only detects the common string `error` field; it does not erase endpoint-specific properties.
- The tests assert exact envelope keys for the covered success responses and retain the existing behavioural tests for ticker scoping, refresh behaviour, FX failure, and saved-history behaviour.

## Remaining contracts

This first slice covers Dashboard, portfolio news and saved holding analysis. It does not claim complete field-level capture for Chat, Activity, Cash Movements, Positions/Trades, Charts, Opportunities, Import/Restore, Fees, Diagnostics, Decision Outcomes or Research. Those contracts should be captured alongside the screen that consumes them, using the real Worker handler and fixture-backed tests before that screen is migrated.

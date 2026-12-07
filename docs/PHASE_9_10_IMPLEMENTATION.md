# Phase 9 and 10 implementation status

## Phase 9: AI reliability

The requested Phase 9 architecture is already present and is retained without replacing working behaviour:

- src/ai/prompt/ splits instructions into named, deduplicated sections and versions the prompt.
- src/ai/structured-output.ts accepts the strict JSON contract, resolves only allow-listed placeholders from deterministic report fields, and rejects malformed placeholders, literal numeric claims, unsupported tickers, unsafe trade instructions and decision conflicts.
- src/ai/validation.ts is shared by ILMU and Gemini. src/ai/router.ts forces structured output and validation on for both providers.
- src/ai/context.ts scopes position questions and slims context to the relevant holdings, risk queue and evidence.
- Golden AI fixtures cover 11 report scenarios. Provider tests cover evidence rejection and routing behaviour.
- src/news/llm-classifier.ts is an optional schema-validated ILMU classifier. It is disabled by default, capped per classification request, cached, and falls back to the existing deterministic keyword classification if disabled or invalid.
- The Daily Losers shortlist is deterministic. AI does not select or rank candidates.

No LLM is allowed to calculate financial values, invent numeric claims, or place trades. Invalid portfolio commentary falls back to deterministic report output.

## Phase 10: hardening and hygiene

### Completed before this extraction

- Chat rate limiting uses one atomic D1 upsert with ON CONFLICT ... DO UPDATE and RETURNING. The application fails closed when the counter cannot be read. The existing rate-limit test exercises concurrent calls and asserts the atomic SQL contract.

### Delivered in the current modularization series

- API route matching is separated from the Worker entry point and grouped into research, decision, assistant/news, opportunity and portfolio route modules under src/routes/. Historical simulation/universe research endpoints and position chart generation now live in their corresponding research and portfolio modules.
- Assistant dashboard, news, chat, saved holding-analysis history and holding-analysis generation endpoints now live in the assistant route module. The shared cached/classified decision-news context loader lives in src/news/decision-context.ts. Decision readiness, evaluation, backfill and schema-diagnostics endpoints now live in the decision route module.
- Portfolio activity, cash-movement listing/creation, portfolio-history, position create/trade/NAV/update/delete, backup/export/restore and position-import endpoints now live in the portfolio route module. The shared idempotent mutation wrapper is in src/mutations.ts.
- Fee estimates, Daily Losers discovery, manual baseline-backfill endpoint, baseline-queue diagnostics/evaluation, basket planning and full opportunity-analysis endpoints now live in the opportunities route module. The backfill runner is injected to avoid a circular dependency. The shared Malaysia-local date helper is in src/time.ts.
- JSON response/security-header helpers are in src/http.ts.
- Access authentication and chat rate-limit middleware are in src/middleware.ts.
- The browser entry is loaded as an ES module and reduced to app orchestration. Shared DOM, formatting, Markdown, chat, news, dashboard, holdings, opportunities, Decision V2 and position-detail controllers are separated under public/modules/. Every module is syntax-checked and the module graph is imported in Vitest.
- Scheduled cron dispatch is isolated in src/scheduled.ts, with a regression test for the exact 30 9 * * 1-5 Daily Losers cron and the fallback portfolio snapshot path. The weekday portfolio snapshot and its idempotent D1 persistence live in src/jobs/portfolio-snapshot.ts; Daily Losers watchlist/outcome/baseline backfill lives in src/jobs/losers.ts.
- Route dispatch, HTTP helper and frontend module-boundary tests protect the extracted contracts.

### Phase 10 completion

- The Worker entry point is now a readable composition layer: it declares the route-handler map, scheduled-job map, health endpoint and static-asset fallback. Endpoint and job implementations live in their domain modules.
- public/app.js remains the application orchestrator for cross-view event wiring and the remaining form workflows. Stable feature renderers/controllers are separated into browser modules and covered by syntax/import checks.
- CI and Validate run the TypeScript build, JavaScript and browser-module syntax checks, Vitest, Python unit tests, npm audit and Wrangler deploy dry run.

Phase 10 is complete. Future feature work should continue to preserve the existing route contracts, cron dispatch, bounded Yahoo usage, queue limits, D1 idempotency and textContent-based rendering.

These changes are structural only. They do not alter decision policy, accounting, portfolio calculations, market-data budgets, API fields, or UI behaviour.

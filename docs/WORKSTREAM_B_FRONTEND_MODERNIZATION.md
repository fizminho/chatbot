# Workstream B: Frontend and backend modernization

## Goal

Introduce a React/Vite frontend foundation and a clearer backend route structure without changing Sembang's financial calculations, report contracts, authentication, or production behaviour.

The current production application remains served from `public/` by the Cloudflare Worker. The current API is already split into domain route modules under `src/routes/`; the Worker entry point delegates to those modules through the existing dispatcher. Hono is not yet part of the runtime.

## Guardrails

- Keep the Cloudflare Worker, D1 and KV architecture. Do not add a separate application server.
- Preserve every existing API path, method, request shape, response field, auth check and same-origin guard.
- Do not change calculation, decision, journal, market-data, AI or database behaviour in this workstream.
- Keep the existing production UI intact until each replacement screen passes API-contract and functional-parity tests.
- Build the React preview outside `public/`; it must not be served or deployed as the production UI yet.
- Keep the current frontend available as the rollback path until final parity checks pass.

## Stages

1. **Foundation (this PR):** add React, React DOM, Vite, a separate frontend TypeScript configuration, a minimal responsive preview shell, and an isolated build to `dist/frontend`. Add tests that prevent the shell from calling live APIs or changing the Worker asset directory.
2. **Contract inventory:** document the existing API routes, payloads, response fields, authentication and error behaviour. Add contract fixtures/tests before moving screens.
3. **Design system:** establish shared mobile-first tokens and accessible components in the new frontend, without replacing production screens.
4. **Screen migration:** migrate Dashboard/Portfolio, Analyser/Opportunities, and AI Chat/News in separate, parity-tested slices. Keep the existing API contract as the adapter boundary.
5. **Backend routing:** evaluate and introduce Hono only as a separate behaviour-preserving change. Existing domain route modules remain the source of truth; test route parity before switching dispatch.
6. **Retirement:** remove the legacy `public/app.js` only after all screens, browser tests, API contracts, mobile layouts, security checks and production smoke tests pass.

## Acceptance criteria for the foundation

- Existing `npm run build`, `npm test`, Worker asset configuration and deployment commands remain unchanged in behaviour.
- `npm run ui:build` type-checks and builds the preview into `dist/frontend`.
- The preview has no API calls and contains no portfolio data.
- The existing `public/index.html`, `public/app.js` and production styles remain the live application.
- No D1 migration, Worker route, API response or production secret changes.

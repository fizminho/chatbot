# Workstream B: Dashboard / Portfolio overview

## Scope
This slice replaces the static React design-system gallery with a read-only Dashboard / Portfolio overview. It consumes the existing same-origin `GET /api/dashboard` endpoint through the captured `DashboardResponse` contract.

## Display
- Combined MYR portfolio value, invested value, cash and unrealised P/L are shown only when the deterministic report marks the combined valuation complete.
- Native USD and MYR wallet balances remain separate and are displayed in their original currencies.
- Holdings show quantity, last price, market value, unrealised P/L and market-data source.
- Report freshness, generation time, FX quote and price completeness are visible.
- Missing values remain unavailable. They are never replaced with zero.

## Boundaries
- Read-only: no trade, cash, settings, or portfolio mutation actions.
- No Worker route, API response, calculation, D1 schema, authentication, cron or production asset changes.
- API requests are relative to the current origin. The Vite preview does not proxy to or fetch the production site.
- Production continues serving the existing `public/` frontend until a later parity-reviewed cutover.

## Validation
- Type-check and Vite build.
- Existing Worker dashboard contract tests.
- Frontend source tests for same-origin API use, read-only rendering, unavailable states and no production URL.

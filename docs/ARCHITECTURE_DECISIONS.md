# Architecture Decisions and Foundation Baseline

**Status:** Repository foundation implemented. Cloudflare provisioning remains a deployment prerequisite.

## Reconciled architecture

PLAN.md describes a Worker serving static HTML/JS from `public/`. KitaNotes uses Vite, but this project adopts its deployment mechanics rather than its frontend stack:

- One Worker serves `public/` and API routes through Workers Static Assets.
- Plain HTML/CSS/JS keeps the first release small; TypeScript handles Worker logic and later financial calculations.
- D1 stores holdings, transactions, settings and chat history.
- KV stores market cache and rate-limit counters.
- Cloudflare Access protects the hostname; API routes independently verify the Access JWT.
- GitHub Actions validates; Cloudflare Workers Builds deploys from main.
- No Pages split, Telegram, order placement or paid services in v1.

## Authentication

Cloudflare Access is the sole v1 authentication mechanism. The Worker validates `Cf-Access-Jwt-Assertion` against the configured team issuer, published JWKS and application audience. Missing configuration or invalid tokens fail closed. The Access application must protect the Worker hostname. A custom passcode fallback is not implemented.

## Data and AI boundaries

The initial D1 migration creates holdings, transactions, chat_messages and settings. Financial calculations will be deterministic, unit-tested TypeScript functions. Gemini may call tools and explain outputs, but must not calculate, round, convert, estimate or invent financial numbers. Yahoo Finance is unofficial; market responses must include source/timestamp and explicitly represent stale/missing data.

The current chat endpoint is an echo-only scaffold, not investment analysis.

## Deployment

Workers Builds: production branch `main`, root directory repository root, build command `npm run build`, deploy command `npm run cf:deploy`. The deploy script checks types/tests, applies remote D1 migrations, then deploys. GitHub Actions is validation only.

Wrangler intentionally has no fabricated D1/KV IDs. Provision this project's own resources, uncomment bindings and supply actual IDs before production deployment. The migration-aware deploy command fails closed until D1 is configured.

## Delivered

- [x] Worker routing/static assets and mobile chat shell
- [x] Cloudflare Access JWT verification and same-origin POST validation
- [x] D1 initial schema, persistence/history layer
- [x] KV hourly rate-limit integration
- [x] Message/session validation
- [x] GitHub Actions typecheck, tests, audit and Wrangler dry-run
- [x] Wrangler migration-before-deploy command
- [x] Setup/deployment documentation

## Next phases

1. Holdings commands and D1 data-access tests.
2. Yahoo Finance/FX fetchers, cache and freshness/error handling.
3. Pure calculation engine: indicators, portfolio weights, brackets and worst-case loss.
4. Gemini function-calling agent, deterministic tool dispatch and non-AI fallback.
5. Hardening, production smoke tests and monitoring.

## External prerequisites

Create D1 database `chatbot-db` and KV namespace `CACHE`; add their IDs to Wrangler config; configure Access policy and Worker vars `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`; connect Workers Builds; verify first remote migration and deployment. No paid AI or infrastructure is enabled.

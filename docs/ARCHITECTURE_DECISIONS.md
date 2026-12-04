# Architecture Decisions and Foundation Baseline

**Status:** Worker foundation, Phase 2 indicators/regime, and Phase 3 bracket/trailing calculations are implemented additively for review. V1 remains authoritative; Cloudflare provisioning remains a production prerequisite.

## Architecture

PLAN.md describes a Worker serving static HTML/JS from `public/`. This project adopts KitaNotes' deployment mechanics rather than its Vite frontend stack: one Worker serves `public/` and API routes; TypeScript handles Worker logic and calculations; D1 stores holdings, transactions, settings and chat history; KV stores market cache and rate limits. Cloudflare Access protects the hostname and API routes verify its JWT. GitHub Actions validates; Cloudflare Workers Builds deploys from main. No Pages split, Telegram, order placement or paid services in v1.

## Authentication

Cloudflare Access is the sole v1 authentication mechanism. The Worker validates `Cf-Access-Jwt-Assertion` against the configured issuer, published JWKS and application audience. Missing configuration or invalid tokens fail closed. The Access application must protect the Worker hostname.

## Data and AI boundaries

The initial D1 migration creates holdings, transactions, chat_messages and settings. Holdings commands use parameterized SQL and D1 batch operations for buy/sell updates plus transaction records. Gemini may call tools and explain outputs, but must not calculate, round, convert, estimate or invent financial numbers. Yahoo Finance is unofficial; market responses must include source/timestamp and explicitly represent stale/missing data.

Free-text AI analysis is intentionally not enabled. Unknown free text receives a clear message that the market-data/calculation phases are pending.

## Deployment

Workers Builds: production branch `main`, root directory repository root, build command `npm run build`, deploy command `npm run cf:deploy`. The deploy script checks types/tests, applies remote D1 migrations, then deploys. GitHub Actions is validation only. Wrangler has no fabricated D1/KV IDs; provision project-specific resources and uncomment bindings before production deployment.

## Delivered

- [x] Worker routing/static assets and mobile chat shell
- [x] Cloudflare Access JWT verification and same-origin POST validation
- [x] D1 schema and chat persistence/history layer
- [x] KV hourly rate-limit integration
- [x] Holdings commands: /newpos, /add, /sell, /holdings, /nav, /cash, /import, /instrument, /help
- [x] Weighted average cost, fee handling, sell quantity validation and closed-position deletion
- [x] Bursa .BMS to Yahoo .KL symbol mapping
- [x] GitHub Actions typecheck, tests, dependency audit and Wrangler dry-run
- [x] Wrangler migration-before-deploy command\n- [x] Phase 0 deterministic report regression goldens\n- [x] Phase 1 instrument configuration and idempotent v1 decision journal
- [x] Phase 2 indicators v2, two-close regime and cached benchmark context (shadow only)
- [x] Phase 3 bracket v2, verified exchange-aware tick module, and high-watermark trailing v2 (shadow only; see `BRACKETS_TRAILING_V2.md`)

## Next phases

1. Decision Engine v2 in shadow mode, preserving v1 outputs.
2. Daily Losers pipeline overhaul with deterministic gates and journal baseline.
3. Backtesting and calibration before any switch-over decision.
4. Portfolio risk analytics, accounting upgrades, AI improvements and separate engineering hygiene work.

See `AGENT_IMPROVEMENT_BRIEF.md` and the phase-specific implementation notes for acceptance criteria and rollout constraints.

## External prerequisites

Create D1 database `chatbot-db` and KV namespace `CACHE`; add IDs to Wrangler config; configure Access policy and Worker vars `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`; connect Workers Builds; verify first remote migration and deployment. No paid AI or infrastructure is enabled.

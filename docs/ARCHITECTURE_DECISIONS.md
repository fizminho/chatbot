# Architecture Decisions and Foundation Baseline

**Status (5 December 2026):** Phases 0–4 and Phase 4b are merged to main. Phase 5 offline backtest tooling is being added; empirical evaluation is pending a real historical dataset and dated news evidence. Decision Engine v2 remains shadow-only. Cloudflare production deployment and remote migration verification are separate operational checks.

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
- [x] Phase 2 indicators v2 and market-regime detection (shadow/additive only)
- [x] Phase 3 structural brackets v2 and high-watermark trailing v2 (shadow/additive only)
- [x] Phase 4 Decision Engine v2 with hard gates, hysteresis, v2 journal, attention queue and collapsed shadow panel (v1 remains authoritative)
- [x] Phase 4b Daily Losers v2 research pipeline, journal baseline, watchlist/outcomes, read-only basket planner and live evaluation (v1 remains authoritative)
- [x] Phase 5 offline backtest tooling and statistical reference tests (actual historical run pending dataset)

## Next phases

1. **Phase 5 empirical evaluation:** supply/fetch a fixed 30–60 symbol historical dataset and dated historical news evidence; run calibration A, validation B and untouched hold-out; publish results in `docs/DECISION_V2_EVALUATION.md`. V2 stays shadow until all acceptance criteria are supported.
2. **Phase 6 switch-over:** not started and only eligible if Phase 5 passes. No switch is part of the current work.
3. **Later work:** portfolio risk analytics, accounting upgrades, AI improvements and separate engineering hygiene work.

See `AGENT_IMPROVEMENT_BRIEF.md` and the phase-specific implementation notes for acceptance criteria and rollout constraints.

## External prerequisites

Create D1 database `chatbot-db` and KV namespace `CACHE`; add IDs to Wrangler config; configure Access policy and Worker vars `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`; connect Workers Builds; verify first remote migration and deployment. No paid AI or infrastructure is enabled.


## Phase 3 implementation notes (shadow only)

- `calculateBracketV2` and `updateTrailingStateV2` are additive research calculations. The existing v1 bracket and persisted trailing-stop path remain the only source for management, sizing, exit plans and action labels.
- V2 trailing state stores `highest_high` and `high_watermark_high_date` in migration `0013_position_trailing_high.sql`. This uses migration 0013 before the later Daily Losers journal work; that future migration must therefore take the next unused prefix (0014), not reuse 0013.
- Bursa ordinary-security ticks follow the Bursa Malaysia Participating Organisations' Trading Manual: RM0.005 below RM1, RM0.01 from RM1 to RM9.99, RM0.02 from RM10 to RM99.98, and RM0.10 from RM100. Equity-based and commodity-based ETF ticks share the price-banded schedule; bond-based ETFs use RM0.001 at any price. The ETF subtype is not currently captured in instrument configuration, so v2 deliberately withholds tick rounding for Bursa ETFs until it is known.
- Yahoo exchangeName/fullExchangeName metadata now routes USD securities to Bursa, US NMS, US OTC or unknown-market handling. Bursa-listed USD securities use Bursa tick bands. US OTC and unknown USD listings withhold v2 bracket generation rather than inheriting NMS ticks. US NMS uses a conservative $0.01 display grid at or above $1 and $0.0001 below $1; this is advisory rounding, not order validation.
- The stock cache schema is versioned separately from benchmark/FX cache keys so pre-exchange-metadata records cannot be mistaken for known US listings.
- V2 trailing and informational lot stops use the exchange-aware tick helper when the schedule is known. The lot entry uses the latest buy price adjusted for known split events, or average cost for imported holdings without a buy record.
- Resistance candidates include confirmed swing highs, Donchian55, the 52-week high, Bollinger upper only in RANGE, and a measured-move projection only after a confirmed 20-bar breakout. TP1 requires at least 0.75R; TP2 is the next candidate and is capped by the 52-week high.
- The structural stop also considers the most recent confirmed higher low. The ATR stop is selected only when the higher candidate leaves at least 1.0 ATR of room; otherwise the structural stop is retained.
- Net breakeven is withheld whenever the configured Moomoo fee estimate is incomplete, including US estimates without a valid USD/MYR rate for Malaysian stamp duty.
- Both close and high watermark series are persisted; the v2 watermark mode supports `close` or `high`, defaulting to `high`. The v2 initial risk-per-share anchor is captured on the first available bracket for a position lifecycle and persisted; imported holdings without a historical entry-risk record are seeded from the first v2 bracket available after rollout. Splits scale the anchor. Added lots do not replace it.
- V2 time-stop advisory remains untriggered until a deterministic decision score exists. Intraday stop flags are informational only and never override daily-close logic.


## Phase 4 implementation notes (shadow only)

- `DECISION_ENGINE_V2=shadow` enables the engine; any other value (including `off`) disables v2 calculation and journal writes. Wrangler defaults the flag to `shadow`.
- Decision-specific features are recomputed using the v2 structural stop and targets. The existing Phase 2 feature/report fields are not changed.
- The first matching hard gate owns the action. Gate-driven escalation is immediate and cannot weaken a stronger prior action. Score-driven defensive changes use the two-snapshot thresholds; de-escalation uses action-specific entry thresholds plus a 0.10 buffer and requires the previous snapshot to have no active gate.
- The engine writes idempotent `decision_v2.0` rows to the existing `decision_journal`; it reads prior gate state and entry-quality qualification for hysteresis. It does not change the v1 journal policy.
- Portfolio stop exposure uses current price-to-effective-stop distance in combined MYR, matching the existing sizing engine. All non-MMF positions must have fresh prices and valid stops before aggregate exposure is considered complete.
- Add-candidate qualification requires a positive sizing-derived additional quantity, projected combined weight ≤ 25%, projected stop exposure ≤ 5%, fee-complete structural RR, relative strength, regime/pullback quality, a clean event window, known non-negative news assessment and two qualifying snapshots.
- The portfolio calculation does not yet receive a reliable deterministic news assessment. Unknown news blocks add-candidates. Manual event dates use weekday counting, not exchange-specific holiday calendars. Strategy tags protect value/income holdings from trend-only exit review; thesis-specific weights are deferred until calibration evidence exists.
- The top-five attention queue leads the chat report; detailed v2 evidence is collapsed by default. The renderer builds DOM nodes and uses text nodes, preserving the existing XSS safety property.
- AI providers are explicitly instructed to treat all v2 decisions and scores as shadow context only. V1 management, stops, sizing, exit plans and labels remain authoritative.
- TypeScript build, Vitest, Python reference tests, dependency audit, UI syntax check and Wrangler deployment dry-run pass in PR #88. This does not prove that the production D1 migration state or deployed Worker has been verified.
- The current weekday cron persists monitoring and decision snapshots; there is no separate outbound scheduled-digest channel yet.

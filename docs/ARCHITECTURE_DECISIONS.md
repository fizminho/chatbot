# Architecture Decisions and Foundation Baseline

> **Superseded note (standardise-on-v2 change):** The `off`/`shadow`/`on` rollout flags for Decision Engine v2, Accounting V2, Daily Losers v2 and AI output validation/format have been removed. Decision Engine v2, Accounting V2 and the structured AI output path with numeric validation are unconditional; Daily Losers v2 is on/off via `LOSERS_PIPELINE_V2` and auto volatility via `LOSERS_AUTO_VOLATILITY`. The sections below are a dated record of the decisions at the time and mention shadow modes that no longer exist.

**Status (2026-12-05):** The implementation work described in the V2 agent brief, Phases 0–10, is merged to `main`. The owner approved early release without a mandatory multi-week shadow period. Decision Engine V2, Accounting V2 and Daily Losers V2 are active by explicit operator decision. Multi-week outcome evaluation is post-release monitoring, not a release gate; no predictive edge or improved returns are claimed. Production deployment and live D1 journal/migration operation must still be verified independently of GitHub CI.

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
- [x] Phase 3 structural brackets v2 and high-watermark trailing v2 (authoritative for mature positions; V1 retained as provisional fallback/comparison)
- [x] Phase 4 Decision Engine v2 with hard gates, hysteresis, v2 journal and attention queue (initially implemented in shadow mode; later activated early for eligible action labels)

## Post-release work

1. Verify the Cloudflare Workers Builds deployment from `main` and confirm remote D1 migrations, including migration 0019, are applied. GitHub Actions CI/Validate are validation-only and do not prove production deployment.
2. Verify live journal writes, outcome backfill, portfolio-risk cache coverage and the new atomic D1 chat rate limiter through the deployed Worker.
3. Continue 5/20/60-session outcome collection, paired V1/V2 comparisons and action-flip monitoring after release. Treat this as operational quality monitoring and a rollback signal, not a release gate.
4. Keep the structured AI output format and numeric-evidence validator enabled: the chat router explicitly selects `outputFormat: structured` and `validationMode: on`. The optional LLM news classifier remains separately controlled by `AI_NEWS_CLASSIFIER`.

Phase 4b Daily Losers V2 is activated by operator choice. The V2 verdict is authoritative while its flag is on; the multi-week baseline evaluation in §16.11 remains incomplete. See `AGENT_IMPROVEMENT_BRIEFv2.md` and `docs/DAILY_LOSERS.md` for acceptance criteria and rollout constraints.

## External prerequisites

Historical provisioning checklist: the repository now contains the configured D1 database and KV namespace bindings in `wrangler.toml`, and the production Worker is `sembang`. Do not create duplicate resources. Cloudflare Access policies, Worker secrets (including provider keys), Workers Builds settings and the remote migration state remain external operational facts and must be verified in the Cloudflare dashboard. No paid AI or infrastructure is required by this architecture.


## Phase 3 implementation notes (mature-position V2 authority)

- `calculateBracketV2` and `updateTrailingStateV2` are authoritative for positions with standard-history mode, at least 60 valid daily bars and a valid V2 structural stop. The report promotes their stop/targets into management, exit planning, portfolio risk and sizing.
- `levelsAuthority` is emitted as `v2` for eligible mature positions and `v1` for short-history, IPO-discovery, invalid-market or otherwise incomplete V2 level sets. V1 trailing columns continue to be maintained for comparison/rollback, but do not override mature V2 levels.
- V2 trailing state stores `highest_high` and `high_watermark_high_date` in migration `0013_position_trailing_high.sql`. Migration `0020_position_monitoring_authority.sql` adds a source label to monitoring history so old V1 target snapshots cannot become the initial V2 target anchor.
- Bursa ordinary-security ticks follow the Bursa Malaysia Participating Organisations' Trading Manual: RM0.005 below RM1, RM0.01 from RM1 to RM9.99, RM0.02 from RM10 to RM99.98, and RM0.10 from RM100. Equity-based and commodity-based ETF ticks share the price-banded schedule; bond-based ETFs use RM0.001 at any price. The ETF subtype is not currently captured in instrument configuration, so v2 deliberately withholds tick rounding for Bursa ETFs until it is known.
- Yahoo exchangeName/fullExchangeName metadata now routes USD securities to Bursa, US NMS, US OTC or unknown-market handling. Bursa-listed USD securities use Bursa tick bands. US OTC and unknown USD listings withhold v2 bracket generation rather than inheriting NMS ticks. US NMS uses a conservative $0.01 display grid at or above $1 and $0.0001 below $1; this is advisory rounding, not order validation.
- The stock cache schema is versioned separately from benchmark/FX cache keys so pre-exchange-metadata records cannot be mistaken for known US listings.
- V2 trailing and informational lot stops use the exchange-aware tick helper when the schedule is known. The lot entry uses the latest buy price adjusted for known split events, or average cost for imported holdings without a buy record.
- Resistance candidates include confirmed swing highs, Donchian55, the 52-week high, Bollinger upper only in RANGE, and a measured-move projection only after a confirmed 20-bar breakout. TP1 requires at least 0.75R; TP2 is the next candidate and is capped by the 52-week high.
- The structural stop also considers the most recent confirmed higher low. The ATR stop is selected only when the higher candidate leaves at least 1.0 ATR of room; otherwise the structural stop is retained.
- Net breakeven is withheld whenever the configured Moomoo fee estimate is incomplete, including US estimates without a valid USD/MYR rate for Malaysian stamp duty.
- Both close and high watermark series are persisted; the v2 watermark mode supports `close` or `high`, defaulting to `high`. The v2 initial risk-per-share anchor is captured on the first available bracket for a position lifecycle and persisted; imported holdings without a historical entry-risk record are seeded from the first v2 bracket available after rollout. Splits scale the anchor. Added lots do not replace it.
- V2 time-stop advisory remains untriggered until a deterministic decision score exists. Intraday stop flags are informational only and never override daily-close logic.


## Phase 4 implementation notes (active V2 decision engine)

- Historical rollout note: Decision Engine V2 was first introduced behind `DECISION_ENGINE_V2`; the flag has since been removed. The current engine and V2 journal are unconditional, and eligible V2 actions are mapped to user-facing management labels. V1 remains a comparison/rollback reference.
- Decision-specific features are recomputed using the v2 structural stop and targets. The existing Phase 2 feature/report fields are not changed.
- The first matching hard gate owns the action. Gate-driven escalation is immediate and cannot weaken a stronger prior action. Score-driven defensive changes use the two-snapshot thresholds; de-escalation uses action-specific entry thresholds plus a 0.10 buffer and requires the previous snapshot to have no active gate.
- The engine writes idempotent `decision_v2.0` rows to the existing `decision_journal`; it reads prior gate state and entry-quality qualification for hysteresis. It does not change the v1 journal policy.
- Portfolio stop exposure uses current price-to-effective-stop distance in combined MYR, matching the existing sizing engine. All non-MMF positions must have fresh prices and valid stops before aggregate exposure is considered complete.
- Add-candidate qualification requires a positive sizing-derived additional quantity, projected combined weight ≤ 25%, projected stop exposure ≤ 5%, fee-complete structural RR, relative strength, regime/pullback quality, a clean event window, known non-negative news assessment and two qualifying snapshots.
- The portfolio calculation does not yet receive a reliable deterministic news assessment. Unknown news blocks add-candidates. Manual event dates use weekday counting, not exchange-specific holiday calendars. Strategy tags protect value/income holdings from trend-only exit review; thesis-specific weights are deferred until calibration evidence exists.
- The top-five attention queue leads the chat report; detailed v2 evidence is collapsed by default. The renderer builds DOM nodes and uses text nodes, preserving the existing XSS safety property.
- At initial implementation, AI providers treated V2 decisions as shadow context. Following the 2026-12-05 activation, AI instructions now treat the V2-mapped action label as authoritative for eligible positions. V1 remains a comparison/rollback reference; legacy stops, brackets, sizing and exit plans remain unchanged.
- TypeScript build, Vitest, Python reference tests, dependency audit, UI syntax check and Wrangler deployment dry-run pass in PR #88. This does not prove that the production D1 migration state or deployed Worker has been verified.
- The current weekday cron persists monitoring and decision snapshots; there is no separate outbound scheduled-digest channel yet.




## Phase 8 accounting V2 core (2026-12-05, PR 1 of 2)

- Adds pure FIFO lot replay as an alternative view; existing average-cost accounting remains primary and untouched.
- FIFO capitalizes buy fees into lot cost, deducts sell fees from realized P/L, and normalizes pre-split trades into current share units using dated Yahoo split ratios.
- USD lot decomposition uses the trade-date FX rate and current validated FX. Missing historical rates leave native-currency P/L available but withhold the MYR price/FX split.
- Adds XIRR (Newton with bisection fallback), snapshot-chain-linked TWR, and dividend aggregation functions with deterministic TypeScript and Python references.
- XIRR uses investor-perspective cash flows: initial portfolio value is negative, deposits are negative, withdrawals positive, and terminal portfolio value positive. Dividend and trade movements are internal and are not external XIRR flows.
- TWR uses complete portfolio snapshots and their net external flow, chain-linked using an end-of-period flow convention. Gaps over seven calendar days (a conservative operational check) or incomplete/manual snapshots withhold TWR; annualized TWR is withheld for observation windows shorter than 30 days.
- This PR is calculation-only: no D1 schema, commands, report fields or runtime behavior change. The integration PR will add the dividend ledger, capture USD/MYR at trade recording, wire split events and history snapshots, and surface the new metrics without replacing average-cost fields.

## Phase 8 accounting V2 integration (2026-12-05, PR 2 of 2)

- Historical rollout note: Accounting V2 was initially activated with `ACCOUNTING_V2=on`; the flag has since been removed and the additive report/history metrics are unconditional. The new trade FX and dividend fields remain data capture, not evidence of improved returns or completed validation.
- Migration `0016_accounting_v2.sql` adds `transactions.usd_myr_rate` and the ticker-linked `dividends` ledger. The existing cash movement ledger remains the cash source of truth.
- New USD buy/sell records capture the latest validated USD/MYR rate when KV is available. If no rate is available, the trade is still recorded and the FX decomposition is withheld. Older USD trades can receive a missing rate through `/fxrate TRANSACTION_ID USD_MYR_RATE`; the command does not overwrite an existing captured rate.
- Dividend entries add one positive `dividend` cash movement and one ticker-linked ledger row in a single D1 batch. Legacy untickered dividend movements remain supported and count toward currency-level performance, but cannot be attributed to a ticker.
- The report attaches FIFO realized/unrealized P/L, net dividends and MYR price/FX effects as an alternative diagnostic. Existing average-cost fields, cash balances, position quantities, brackets, stops and sizing are unchanged.
- Portfolio history exposes separate USD and MYR TWR and XIRR. TWR requires complete, continuous snapshots (maximum seven calendar days between observations, a conservative operational check) and assumes net external flows occur at period end. Annualized TWR is withheld for observation windows shorter than 30 days. XIRR uses exact dated cash-movement timestamps and complete initial/terminal valuation anchors; deposits are negative investor flows, withdrawals positive. Trades and dividends are internal portfolio movements.
- No combined MYR XIRR/TWR is displayed. Historical combined valuation anchors and full historical FX valuation data are not available, and today's FX is not substituted.
- Backups include `usd_myr_rate` and `dividends`; older schema-v1 backups without these fields remain restorable. Closed-ticker transactions are retained rather than rejected for not matching a current holding.
- D1 migrations are applied by the existing `npm run cf:deploy` script before Worker deployment. No manual SQLite or local migration step is required.


## Phase 7 portfolio risk V2 (2026-12-05)

- PR #138 adds the pure deterministic calculation core and TypeScript/Python reference tests. The report integration adds an optional `portfolioRiskV2` field and a clearly labelled shadow section.
- Historical MYR returns use the existing dated Yahoo position candles. USD positions are converted with same-date historical `MYR=X` closes retained in the existing KV evaluation cache by the normal FX fetch. No additional Yahoo request or D1 migration is introduced.
- If the current FX quote is unavailable, the historical FX series is missing/stale, a holding lacks fresh dated prices, combined MYR valuation is incomplete, or at least 40 aligned observations are unavailable, combined risk metrics are withheld. Today's FX rate is never substituted for historical FX.
- The engine calculates portfolio volatility, historical 95% VaR/ES, drawdown, effective bets, pairwise correlation (80% overlap requirement), correlation clusters (correlation >= 0.70), risk contribution (flags contributors above 35%), currency-matched benchmark beta, beta-based simultaneous benchmark -10% stress and static USD/MYR +/-5% exposure stress.
- Ten-day VaR/ES are explicitly approximate square-root-of-time scalings. Historical risk measures are not forecasts or predictive guarantees.
- Cash and money-market funds are excluded from the return matrix and treated as zero-return NAV weight; USD exposure stress includes USD holdings, MMFs and cash. A beta-based simultaneous benchmark -10% stress is also reported as a deterministic scenario, not a forecast.
- Cluster stop-exposure uses a 2.5% NAV diagnostic cap. Volatility scaling remains unconfigured until a target annual volatility policy is explicitly approved; the report leaves that scale unavailable rather than inventing a target. Existing position sizing, management decisions, stops and trade quantities are unchanged.
- Benchmark beta is withheld when the benchmark close is more than three calendar days away from the latest position close in that currency.
- Production runtime data coverage still requires verification. CI and Wrangler dry-run do not prove that the deployed Worker is reading the expected KV history or displaying non-null metrics.

## Decision Engine V2 production activation (2026-12-05)

The operator explicitly activated Decision Engine V2, Daily Losers V2 and automatic loser volatility before the multi-week validation gates were satisfied. Decision Engine V2 is now unconditional; Daily Losers V2 and automatic loser volatility remain controlled by `LOSERS_PIPELINE_V2` and `LOSERS_AUTO_VOLATILITY`. V2 is authoritative for eligible holding action labels and Daily Losers research verdicts; V1 remains available as a reference and rollback path. Hard risk gates, validated FX requirements, read-only behaviour, deterministic calculations and Yahoo request budgets remain unchanged. This is an early rollout decision, not evidence of predictive edge. Continue journal outcome collection and review; use the documented `off` kill switches for the remaining flagged research features if material regressions are found.


## Phase 9 AI prompt and validation foundation (2026-12-05)

- Prompt rules are grouped into named identity, data-trust, news, decision-overlay, scenario, exit-plan, currency and output sections under `src/ai/prompt/`. Duplicate sentences are removed during composition and the prompt is versioned as `portfolio_prompt_v2.1`.
- Saved holding reviews record the prompt version in additive migration `0017_ai_prompt_version.sql`; older review rows remain readable with a null version.
- A shared numeric-evidence validator is called by both ILMU and Gemini. The former `AI_OUTPUT_VALIDATION` flag has been removed; the current chat router always enforces numeric-evidence validation and returns the deterministic report fallback for invalid output.
- This first Phase 9 change does not introduce another model call, change provider order, increase ILMU budget limits, or switch the output format. Placeholder JSON and context slimming remain follow-up work.


## Phase 9 AI structured output and context routing (2026-12-05)

- The deterministic question router classifies position review, portfolio risk, news, opportunity and what-changed questions before any model call. A ticker-specific question receives only that position, while the complete combined-MYR portfolio summary remains intact.
- Portfolio-wide questions receive the top attention queue and risk contributors (maximum five positions). News, scenarios, accounting rows, risk correlations and concentration rows are scoped to the same ticker set. Daily Losers results are not inferred when discovery data is absent.
- The deterministic what-changed digest is built from `DecisionV2` previous action, current action, transition, gates and review triggers. The model only phrases supplied changes.
- The structured output path accepts exactly `headline`, `points`, `watch` and `missing_data`. Numeric claims in point text must use ticker-scoped placeholders from an explicit allow-list; application code formats and resolves them. Unknown/malformed placeholders, literal numeric claims, unsafe trade instructions, conflicting HOLD language and missing-data/FX omissions are rejected.
- The renderer converts validated JSON back to Markdown for the existing UI. The former `AI_OUTPUT_FORMAT_V2` flag has been removed; the current chat router always selects the structured output path. Prompt version is now `portfolio_prompt_v2.4`.
- The optional ILMU news classifier is implemented behind `AI_NEWS_CLASSIFIER=off`. When enabled, it uses the classification task's mini model, a per-request RM0.05 cap, a 24-hour D1 cache, strict schema validation and keyword fallback. Audit rows retain only title, publisher, URL and classification fields; `primarySourceVerified` always remains false unless a separate host-verification path is added. It is disabled by default to avoid extra model calls. The optional second-pass Devil's Advocate remains deferred because it adds another model call.


## V2 early-release decision (2026-12-05)

The product owner explicitly approved an early V2 release without waiting for the multi-week shadow evaluation period in the original agent brief. Decision Engine V2 and Accounting V2 are now unconditional; their former flags have been removed. `LOSERS_PIPELINE_V2=on` and `LOSERS_AUTO_VOLATILITY=on` remain configured in `wrangler.toml`. Journal outcome collection and evaluation continue as post-release monitoring, not as a release gate. This approval does not disable hard safety gates, FX freshness/validation, market-data freshness checks, numeric-claim validation, or the read-only constraint. Structured AI output and numeric-evidence validation are unconditional in the current router; the optional news classifier remains separately controlled by `AI_NEWS_CLASSIFIER`.


## V3 persistent DecisionV2 monitoring triggers (2026-12-08)

- A narrow `decision_monitoring_triggers` episode table records deterministic `DecisionV2.reviewTriggers` from the existing weekday portfolio snapshot. It is not a general notification service and does not introduce intraday polling.
- One active episode is allowed per ticker/normalized trigger condition. A repeated active condition updates its existing row; a later recurrence after resolution or expiry creates a new episode.
- Only a fresh dated Yahoo/cache observation can resolve a condition that is no longer present. Stale, missing or undated observations mark the episode `unable_to_evaluate` and preserve the warning. Explicitly closed positions resolve their active episodes; absent positions become expired after the 30-day retention window.
- The UI acknowledgement is separate from trigger state (`seen_at`), so viewing a warning does not resolve it. Trigger data is linked to the originating `decision_v2.0` journal row.
- The cron reuses the already-computed report and does not add market-data requests. The feature is additive: scoring, action mapping, brackets, sizing and trade execution are unchanged.


## V3 deterministic structured research artifact (2026-12-08)

- A serialisable `research_v1` record is assembled from existing report, DecisionV2, evidence provenance, instrument configuration and the prior decision-journal snapshot. It is shared by holding and standalone opportunity detail views.
- The record separates thesis, sourced supporting evidence, counter-evidence/risks, invalidation, next action/review trigger, deterministic changes and data quality. No LLM creates this artifact.
- For holdings, the existing DecisionV2 action remains authoritative. For standalone opportunity analysis, the existing opportunity verdict is labelled as research-only; it is not represented as a DecisionV2 holding action.
- The scoped AI context receives the holding artifact. AI may phrase/summarise it only; numeric values continue through the placeholder resolver, including explicit invalidation-level and evidence-score paths.
- Missing FX, news, event-calendar, freshness or prior-journal context remains explicit. No separate provenance database or new market-data requests are introduced.

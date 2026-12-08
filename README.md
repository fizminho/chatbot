# Portfolio Bracket Advisor

Mobile-first, read-only portfolio assistant on Cloudflare Workers. One Worker serves the UI and API.

## Current implementation

- Cloudflare Access authentication, same-origin validation, D1 chat/portfolio storage and atomic D1 chat rate limiting.
- Holdings commands: `/newpos`, `/add`, `/sell`, `/holdings`, `/cash`, `/fxrate`, `/nav`, `/import`.
- Deterministic `computeReport` orchestration returns one structured report containing native-currency position metrics, transaction-history reconciliation, source/as-of metadata, indicators, brackets, management advice, concentration and stop-level risk. USD and MYR remain separate.
- Portfolio Risk V2 diagnostics: correlation clusters, volatility, historical VaR/ES, drawdown, beta, risk contribution, effective bets and a separate risk-contribution attention queue. Missing history/FX withholds portfolio-wide metrics; existing sizing and stops are unchanged.
- Yahoo Finance daily OHLC retrieval with a 15-minute KV cache. The report uses the latest available daily close, not a guaranteed real-time quote.
- Pure technical indicators: SMA/EMA (10, 20, 30, 60), Wilder RSI(14), Bollinger Bands(20, 2σ), Wilder ATR(14), 20-bar high/low and a transparent rule-count signal.
- Read-only position management advisor: monitors stop/target thresholds, highlights gain protection, and prompts partial-profit review at TP1 without placing orders.
- Decision Engine v2 is the single decision system: regime-aware actions, conviction/coverage, hysteresis, explanations and a ranked attention queue. It maps V2 actions into eligible user-facing management labels and writes idempotent `decision_v2.0` journal rows. V1 values are retained as a journal comparison reference.
- Daily Losers v2: benchmark-relative drop cause, trend/stabilisation, structural plan, bounded recent-news evidence and verdicts. V2 is authoritative for the research label; V1 sizing is shown for reference. Benchmark refreshes share the existing 12-symbol Yahoo budget. Enabled by `LOSERS_PIPELINE_V2=on` (set to `off` as a kill switch).
- Daily Losers v2: deterministic drop-cause, trend/stabilisation, structural plan/verdict, budgeted RSS evidence, cumulative basket sizing, journal/outcome calculations and watchlist re-evaluation. V2 verdicts are active as the authoritative research classification by explicit early operator activation; live baseline evaluation remains incomplete.
- Accounting V2 (always on) diagnostic view (not evidence of improved returns): FIFO lot replay with buy-fee capitalization, sell-fee deduction and split normalization; ticker-linked dividend ledger; per-currency XIRR/TWR; and USD price/FX decomposition when trade-date rates are available. Average-cost accounting remains primary.
- Python reference implementations and standard-library tests in `python/`, including report-level aggregation; production calculations run in TypeScript inside the Worker.
- Worker API routing is split into domain modules under src/routes. Portfolio mutations, backup/export/restore and import handlers live in src/routes/portfolio.ts; assistant endpoints live in src/routes/assistant.ts; historical research lives in src/routes/research.ts. Scheduled portfolio snapshots and Daily Losers backfill live in src/jobs/. Shared HTTP response and Access/rate-limit middleware live in src/http.ts and src/middleware.ts.
- The browser UI is modular: DOM, formatting, Markdown, chat, news, dashboard, holdings, opportunities, Decision V2 and position-detail modules live under public/modules/. public/app.js is the application orchestrator.
- Vitest coverage for portfolio and indicator calculations.

## Current limitations

The combined MYR NAV remains dependent on a fresh validated USD/MYR quote; missing FX withholds combined values. The Worker runs a weekday portfolio snapshot and Daily Losers research cron within the existing 12-Yahoo-symbol-per-invocation free-budget cap. Decision Engine v2 action labels and Daily Losers v2 verdicts are authoritative; several weeks of live journal/baseline evaluation remain incomplete, so no improvement or predictive edge is claimed. The V1 decision journal remains available for comparison. Bracket v2 and trailing v2 are reference levels and do not replace the v1 bracket, the persisted v1 trailing stop, exit plans or sizing. Portfolio risk v2 is calculated and displayed from cached daily MYR-denominated returns, including correlation clusters, volatility, historical VaR/ES, drawdown, beta, risk contribution (with a flag above 35% share), effective bets, a separate risk-contribution attention queue, beta-based market-down stress and static FX stress. It requires complete combined valuation, historical USD/MYR data and at least 40 aligned observations; unavailable inputs withhold portfolio-wide metrics. Cash and money-market funds are excluded from the return matrix and treated as zero-return NAV weight; USD exposure stress includes USD holdings, MMFs and cash. Ten-day VaR/ES use approximate square-root-of-time scaling. Risk v2 diagnostics do not change sizing or stops. Accounting V2 is now available as an alternative diagnostic view. FIFO figures are shown only when the available transaction history reconciles to the current holding quantity; missing trade-date FX withholds the USD price/FX split. Older USD trades can be completed with `/fxrate TRANSACTION_ID USD_MYR_RATE`. Per-position dividend detail begins with the new ticker-linked ledger; older untickered dividend entries remain currency-level only. TWR requires complete, sufficiently continuous snapshots, uses an end-of-period external-flow convention and withholds annualization for windows under 30 days; XIRR uses dated external cash movements. Returns are reported separately in USD and MYR; no combined MYR XIRR/TWR is inferred from today's FX. AI prompt rules are split into named sections and versioned. Portfolio advice always uses the structured JSON path and shared numeric-evidence validation. The structured path resolves numeric placeholders from deterministic report fields and rejects malformed output, unknown paths, unsupported literal numbers and unsafe trade instructions; invalid output falls back to the deterministic report. The optional ILMU news classifier is schema-validated, cached in D1 for 24 hours, capped at RM0.05 per classification request and disabled by default (`AI_NEWS_CLASSIFIER=off`); when disabled or invalid, the existing keyword classifier remains authoritative. Audit rows contain only article title, publisher, URL and classification fields, never article body text. Historical risk and decision thresholds are descriptive starting hypotheses, not forecasts or backtested edge. Yahoo Finance availability and rate limits are outside this project's control. Other holdings beyond the refresh budget may use stored manual prices, but undated prices are not treated as valid history. The app remains read-only and does not place trades or provide buy/sell instructions.

## Local development

Requires Node.js 22.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run build
npm test
npm run dev
```

Run the Python reference checks with:

```sh
python -m unittest discover -s python -p 'test_*.py'
```

Authenticated API routes fail closed until Access, D1 and KV are configured.

## Cloudflare provisioning

Create this project's own Worker, D1 database named `chatbot-db`, KV namespace and Cloudflare Access application named `sembang`. Project-specific D1 and KV IDs, plus the Access audience tag, are configured in `wrangler.toml`. Configure `ACCESS_TEAM_DOMAIN` as a Worker variable in Cloudflare using the exact team domain shown in Zero Trust. Never commit API tokens or other secrets. Never reuse KitaNotes resource IDs.

## Workers Builds

Connect this repository in Workers & Pages → Workers Builds: production branch `main`, root directory repository root, build command `npm run build`, deploy command `npm run cf:deploy`.

The deploy script runs typecheck/tests, applies remote D1 migrations, then deploys. GitHub Actions validates; Cloudflare Workers Builds performs production deployment.

## Security

Every API endpoint requires a valid Access JWT. Chat writes require a same-origin Origin header. Messages are capped at 4,000 characters. Chat requests use an atomic D1 hourly counter keyed by a SHA-256 hash of the Access subject; missing D1 or counter errors fail closed. Expired counters are removed by scheduled maintenance. Message bodies are not logged. UI uses textContent, not HTML. No trades are placed.


## Position monitoring history

Each `/report` records a daily snapshot only when a valid dated Yahoo candle is available. Re-running a report for the same candle updates that ticker/date observation rather than creating duplicates. Manual fallback prices are not assigned a fabricated market date. The report shows the latest five snapshots, including close, advisor status, stop, TP1, TP2, gain-lock floor, ATR, RSI and signal. It compares consecutive snapshots to highlight status transitions, daily-close movement, stop tightening/loosening, and target changes. Comparisons remain in each instrument's native currency. This is read-only history: it does not place orders or modify holdings. The D1 migration is applied by the existing `npm run cf:deploy` / Cloudflare deployment workflow.


## Structured report orchestration

The pure `src/calc/report.ts` `computeReport` function combines the already-fetched and validated market snapshots with holdings, cash and transaction history. Its result includes position calculations, source and candle date, indicator snapshots, brackets, read-only management advice, per-currency summaries, concentration flags, stop-level risk and completeness counts. Market fetching and D1 snapshot persistence remain in the Worker boundary. This keeps the calculation deterministic and testable without changing the existing Yahoo cache, bracket formulas, transaction replay or monitoring-history rules. USD and MYR are never added together.

The same aggregation contract has a separate Python standard-library reference and tests. Run both test suites with the existing GitHub Actions validation workflow.


## High-watermark ATR trailing stop

The Worker persists one long-position trailing state per ticker in D1 (`position_trailing_state`). The watermark is the highest valid Yahoo daily close observed since tracking began, not an intraday high. The default chandelier candidate is highest close minus 2.5 × Wilder ATR(14). The effective stop is the maximum of the current technical stop, chandelier candidate and previously stored stop, so it cannot automatically loosen within the same position lifecycle. The effective stop feeds the read-only management advisor and native-currency stop-risk scenario.

Position lifecycle rules:
- First valid dated market observation starts tracking; imported positions are not backfilled with invented entry highs.
- A buy/addition or changed average cost resets the watermark reference to the current close, while retaining the previous effective stop so it cannot ratchet down.
- A partial sale preserves the watermark; a full exit deletes the state. Reopening a closed ticker starts a new tracking lifecycle.
- Yahoo split events adjust the stored watermark and stop into the post-split price scale before the next comparison.
- Missing/undated candles do not change the watermark or stop. Older out-of-order candles are ignored.
- The multiplier is stored per position and defaults to 2.5; no user-facing tuning command is exposed in this phase.

This is a reference risk level, not an order. The Worker never places trades or changes position quantities.


## Optional Gemini portfolio commentary

Free-text chat messages run the deterministic portfolio report first, then make a prose-only request to Google's Gemini Interactions API. The default primary model is `gemini-3.8-flash`. The approved free-tier fallback order is `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-2.5-flash-lite` and `gemini-2.5-flash`. No function-calling tools, Google Search grounding or arithmetic tools are enabled. Gemini receives the user question and computed report JSON, and is instructed to explain only values already present in that report. A numeric-claim guard logs model-output numbers not represented in the computed report JSON.

Gemini is optional. Without a configured key, slash commands and `/report` continue to work. On 404 the missing model is skipped. On 429/quota, 408 or 5xx, Sembang moves to the next approved free model; transient failures are retried once on the same model when the provider retry window is short. Long `Retry-After` / Gemini `retryDelay` values are not slept through inside a Worker request: the app fails over and reports the retry window if all models fail. 401/permission errors stop immediately. Provider logs contain model, status, attempt and retry delay only, never the API key, portfolio JSON or prompt. To inspect them, open **Cloudflare Dashboard → Workers & Pages → sembang → Observability → Logs** and filter for `[gemini]`. If all models fail or output is invalid, the chat displays the deterministic report instead. There is no Gemini-specific per-user quota in this single-owner deployment. The general chat endpoint retains its existing 30-requests-per-hour KV protection limit.

Model selection can be overridden only with names in the allowlist using Worker variables `GEMINI_MODEL` and `GEMINI_MODEL_FALLBACKS` (comma-separated). Unknown or unapproved model names are ignored. If unset, the default primary and fallback order above is used.

### Configure the key

1. Create or use an API key in [Google AI Studio](https://aistudio.google.com/api-keys).
2. In Cloudflare, open **Workers & Pages → sembang → Settings → Variables and Secrets**.
3. Add a secret named `GEMINI_API_KEY` and paste the key directly into Cloudflare. Do not put it in GitHub, `wrangler.toml`, chat messages or source code.
4. Save the secret and allow the Worker to redeploy/restart. The historical migration `0004_gemini_request_limits.sql` is retained for migration-history safety, but its quota table is no longer used by the application.

The approved models are intended to stay within the free-tier model set. Google's free-tier terms currently state that submitted content may be used to improve Google products. Portfolio values and holdings are sent to Google only after the owner configures this secret. Check Google's current [pricing and data-use terms](https://ai.google.dev/gemini-api/docs/pricing) before enabling it.

## Automated daily monitoring snapshots

Cloudflare Cron Triggers run at `30 0 * * mon-fri` UTC (08:30 Malaysia time, Monday to Friday). The scheduled handler reuses the deterministic `/report` pipeline directly, without creating chat messages, calling Gemini or placing orders. It records valid, dated Yahoo daily candles, updates the persistent high-watermark trailing state and upserts monitoring history by `(ticker, as_of_date)`; repeated runs for the same market candle do not create duplicate rows. Weekday scheduling does not model each exchange's holiday calendar: when an exchange is closed, its last available candle remains the observation and the unique ticker/date key prevents duplicate history rows. The current free-budget safeguard refreshes at most 12 Yahoo symbols per invocation. GitHub CI validates the configuration; the production Cron becomes active only after Cloudflare Workers Builds deploys the updated Worker.


## Display-only USD/MYR estimate

When both USD and MYR portfolio totals are fully priced, `/report` fetches Yahoo Finance `MYR=X` (USD/MYR, MYR per USD) and displays an indicative combined MYR estimate. The FX quote uses the latest available daily close and a dedicated one-hour KV cache key, separate from the 15-minute stock-data cache. The cache key includes the requested TTL so an earlier 15-minute cache entry cannot silently shorten the FX cache lifetime. Quotes older than three calendar days or dated in the future are rejected. The report shows the rate, quote date, converted USD component and whether the quote came from Yahoo or KV cache. Freshness is assessed in Yahoo's exchange timezone. If either native-currency total is incomplete or the FX quote is missing, invalid or stale, the combined estimate is withheld and the separate USD and MYR totals remain visible.

This is presentation-only: USD/MYR conversion does not alter holdings, quantities, average costs, native-currency P/L, brackets, stop levels, concentration or stop-risk scenarios. It is not a live executable exchange rate and excludes spreads, fees and conversion costs. The Python standard-library reference and TypeScript tests cover the arithmetic and incomplete-data safeguards.


## AI provider routing (ILMU + Gemini)

Portfolio chat commentary and saved per-holding AI reviews use the same provider router. When `ILMU_API_KEY` is configured, the Worker first selects `ilmu-v3.1` for portfolio reasoning. The cheaper `ilmu-mini-v3.3` is reserved in the task map for summaries and classification, while `ilmu-glm-5.3-flash` is the coding-task choice.

Paid ILMU calls are reserved against a cumulative **RM20** application budget before dispatch, with a default **RM0.35 per-request estimated-cost ceiling**. The reservation uses a conservative input-token estimate and a 2,400-token output cap. Successful response usage settles the reservation using ILMU's prompt, cached and completion token counts; failed calls release it. The ledger is stored in D1 (`ai_provider_usage`) and logs provider/model/task/token counts/estimated RM cost without prompts or portfolio content.

On ILMU insufficient PAYG credit (`402` / `billing.no_allocation`) or exhausted plan quota (`429` / `billing.token_quota_exhausted`), the router immediately tries ILMU's plan-only free models in this order: `nemo-super`, then `ilmu-nemo-nano`. These require access to an ILMU Claw Free/paid plan; they are not public PAYG models. If the account cannot access them, or they fail, the router falls back to the existing Gemini free-model chain. Gemini remains available as the final provider and the deterministic report remains the final fallback.

Configure `ILMU_API_KEY` as a Cloudflare Worker secret. Optional Worker variables:
- `ILMU_BUDGET_RM` (default `20`)
- `ILMU_MAX_REQUEST_COST_RM` (default `0.35`)

Do not put the real API key in GitHub or `wrangler.toml`. Production D1 migrations `0009_ai_provider_usage.sql` and `0010_holding_ai_provider.sql` are applied by the existing Wrangler deploy workflow before the provider is enabled. Saved holding-review history now records both provider and model.


## Phase 3 v2 calculations (reference levels)

The report includes structural bracket v2 and high-watermark trailing v2 as reference levels. Accounting V2 adds alternative FIFO, dividend, per-currency XIRR/TWR and USD price/FX diagnostics; average-cost P/L remains primary. Decision Engine v2 is authoritative for eligible management action labels; V1 values are kept as a journal comparison reference. Stops, exit plans and sizing remain on the v1 calculations. The early V2 activation preceded the multi-week live validation gate. V2 uses Yahoo exchange metadata for tick-market classification: Bursa-listed USD securities use Bursa bands, US OTC and unknown USD exchange listings do not receive assumed NMS bracket levels, and US NMS levels use a conservative display grid. The lot-protective stop uses the latest recorded buy price adjusted for known splits, with average cost as the imported-position fallback. No broker orders are placed. See `docs/PHASE_3_BRACKETS_TRAILING_V2.md` for methodology and limitations.

## Phase 9/10 engineering status

Phase 9 AI foundations are implemented: versioned and deduplicated prompt sections, placeholder-based structured output, shared numeric-evidence rejection for ILMU and Gemini, scoped AI context, golden report scenarios, and an optional schema-validated ILMU news classifier with deterministic keyword fallback. The news classifier remains disabled by default and is not authoritative when unavailable or invalid.

Phase 9 AI reliability and the Phase 10 hardening programme are implemented. The D1 chat limiter uses an atomic upsert with RETURNING; API handlers and scheduled jobs are separated by domain; and browser feature modules are syntax-checked and import-tested. These are behaviour-preserving changes that do not alter route contracts, decision policy or portfolio calculations. Production deployment remains a separate step.


## V3 persistent decision monitoring

The weekday portfolio snapshot now reconciles deterministic DecisionV2 review triggers into D1 state. Trigger episodes retain first-seen and last-evaluated timestamps, their current state, an optional level and the originating decision-journal identifier. The Overview shows unseen triggers as “Triggered since you last looked”, retains active warnings and keeps recent resolved/expired history available. Stale, missing or undated market data changes an active trigger to `unable_to_evaluate` rather than clearing it. This uses the already-computed report and adds no Yahoo requests, intraday polling or paid notification service. Apply `0021_decision_monitoring_triggers.sql` before deploying the UI. See `docs/V3_PERSISTENT_MONITORING.md`.


## Structured research context

Holding and standalone opportunity detail views share the deterministic `research_v1` artifact: thesis, sourced supporting evidence, counter-evidence, invalidation, next review, journal-based changes and data-quality provenance. The holding artifact is included in the scoped AI explanation context; the model may phrase it but cannot invent evidence or actions. Numeric claims continue through the placeholder resolver. See `docs/V3_RESEARCH_ARTIFACT.md`.

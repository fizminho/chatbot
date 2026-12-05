# Portfolio Bracket Advisor

Mobile-first, read-only portfolio assistant on Cloudflare Workers. One Worker serves the UI and API.

## Current implementation

- Cloudflare Access authentication, same-origin validation, D1 chat/portfolio storage and KV rate limiting.
- Holdings commands: `/newpos`, `/add`, `/sell`, `/holdings`, `/cash`, `/nav`, `/import`.
- Deterministic `computeReport` orchestration returns one structured report containing native-currency position metrics, transaction-history reconciliation, source/as-of metadata, indicators, brackets, management advice, concentration and stop-level risk. USD and MYR remain separate.
- Stop-level portfolio risk scenario per currency, summing each equity/ETF position's P/L at its current stop. Missing stops make the result incomplete; MMFs are excluded.
- Yahoo Finance daily OHLC retrieval with a 15-minute KV cache. The report uses the latest available daily close, not a guaranteed real-time quote.
- Pure technical indicators: SMA/EMA (10, 20, 30, 60), Wilder RSI(14), Bollinger Bands(20, 2σ), Wilder ATR(14), 20-bar high/low and a transparent rule-count signal.
- Read-only position management advisor: monitors stop/target thresholds, highlights gain protection, and prompts partial-profit review at TP1 without placing orders.
- Decision Engine v2 computes regime-aware shadow actions, conviction/coverage, hysteresis, explanations and a ranked attention queue when `DECISION_ENGINE_V2=shadow`. It writes separate idempotent `decision_v2.0` journal rows; v1 remains authoritative.
- Daily Losers v2 runs alongside legacy v1 when `LOSERS_PIPELINE_V2=shadow`: benchmark-relative drop cause, trend/stabilisation, Bracket v2 plan, bounded recent-news evidence and shadow verdicts. Benchmark refreshes share the existing 12-symbol Yahoo budget; the UI keeps v1 authoritative and labels v2 as research only.
- Daily Losers v2 research foundations: deterministic drop-cause, trend/stabilisation, structural plan/verdict, budgeted RSS evidence, cumulative basket sizing, and journal/outcome calculations with Python references. These modules are not yet wired as the authoritative live verdict; v1 remains authoritative.
- Python reference implementations and standard-library tests in `python/`, including report-level aggregation; production calculations run in TypeScript inside the Worker.
- Vitest coverage for portfolio and indicator calculations.

## Current limitations

Display-only USD/MYR conversion is implemented for the combined portfolio estimate; native-currency accounting and risk remain separate. Gemini prose commentary is optional and implemented. A weekday Cloudflare Cron Trigger is configured to run the existing deterministic report pipeline to record daily monitoring snapshots after deployment; the same run is subject to the existing 12-Yahoo-symbol-per-invocation free-budget cap. Correlation/beta analytics remain pending. Decision Engine v2 and Daily Losers v2 use documented starting thresholds, not backtested values; Phase 5 validation includes synthetic scenario/replay tests and requires several weeks of live journal comparison before any switch-over. Decision Engine forward outcomes are backfilled from cached Yahoo daily candles by the weekday portfolio snapshot and the protected manual backfill endpoint. Work is bounded to 12 ticker groups and 50 journal rows per run; incomplete 5/20/60-session horizons remain pending. The evaluation endpoint reports v1 and v2 outcomes separately, paired action changes and per-policy action flip rates. Daily Losers v2 is still a staged research pipeline: the endpoint now writes hard-filter-passing journal rows and the ten-weekday watchlist in shadow mode, while legacy v1 remains authoritative. A separate 09:30 UTC weekday cron now re-evaluates up to six watchlist names and collects 1/5/10/20-session forward outcomes within a 12-symbol Yahoo budget; prior regime evidence is persisted for two-close confirmation. The authenticated shared basket planner now sizes only current-session candidate_stabilising names against server-derived NAV, native wallets, fresh FX, concentration, sector and aggregate stop-risk limits; it is illustrative and read-only. Live journal evaluation now compares mature 5/10/20-session verdict buckets against the full provider-decliner baseline, but suppresses metrics below 30 observations. Historical hold-out evaluation and threshold calibration are still pending. Migration `0013_loser_journal.sql` is applied by the existing `npm run cf:deploy` / Cloudflare Workers Builds deployment; confirm it through `/api/diagnostics` after deployment. CI Wrangler dry-run does not prove the production D1 migration has run. Decision v2 is shadow-only: missing news or incomplete combined MYR risk data blocks add-candidate qualification, and no v2 score is a probability of profit. The report's combined MYR estimate is display-only and does not feed native-currency calculations. It does not place trades or provide a buy/sell instruction. Yahoo Finance availability and rate limits are outside this project's control. The report refreshes at most 12 Yahoo symbols per invocation to stay within Cloudflare's free Worker request budget; other positions use a stored manual price if one exists. The daily scheduled snapshot therefore covers at most the first 12 eligible Yahoo positions per run.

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

Every API endpoint requires a valid Access JWT. Chat writes require a same-origin Origin header. Messages are capped at 4,000 characters. KV's read/modify/write rate counter is best-effort under concurrent requests and should be strengthened before material multi-user traffic. Message bodies are not logged. UI uses textContent, not HTML. No trades are placed.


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


## Phase 3 shadow calculations

The report now includes structural bracket v2 and high-watermark trailing v2 as shadow-only comparisons. V1 remains authoritative for management labels, stops, exit plans and sizing; Decision Engine v2 is implemented in shadow mode and remains non-authoritative pending live journal validation. V2 uses Yahoo exchange metadata for tick-market classification: Bursa-listed USD securities use Bursa bands, US OTC and unknown USD exchange listings do not receive assumed NMS bracket levels, and US NMS levels use a conservative display grid. The lot-protective stop uses the latest recorded buy price adjusted for known splits, with average cost as the imported-position fallback. No broker orders are placed. See `docs/PHASE_3_BRACKETS_TRAILING_V2.md` for methodology and limitations.
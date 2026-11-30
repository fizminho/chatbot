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
- Python reference implementations and standard-library tests in `python/`, including report-level aggregation; production calculations run in TypeScript inside the Worker.
- Vitest coverage for portfolio and indicator calculations.

## Current limitations

FX conversion, automated refresh scheduling and Gemini commentary are not implemented. Beta-based concentration checks and a consolidated base-currency risk total are also pending. The report does not combine USD and MYR, place trades, or provide a buy/sell instruction. Yahoo Finance availability and rate limits are outside this project's control. The report refreshes at most 12 Yahoo symbols per request to stay within Cloudflare's free Worker request budget; other positions use a stored manual price if one exists.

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

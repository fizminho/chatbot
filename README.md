# Portfolio Bracket Advisor (Sembang)

A mobile-first, read-only portfolio assistant for a single investor, running as one Cloudflare Worker that serves both the React UI and the API. It tracks Bursa/US holdings, computes a deterministic portfolio report, and advises on stops, targets and review triggers. It never places trades or issues buy/sell instructions.

## What it does

- **Structured portfolio report** — deterministic `computeReport` returns native-currency position metrics (USD and MYR are never summed), transaction reconciliation, indicators, brackets and management advice.
- **Brackets & trailing stops** — deterministic bracket engine plus a persisted high-watermark ATR chandelier trailing stop per ticker (reference levels only; sizing and exits stay on v1 calculations).
- **Decision Engine v2** — the single decision system: regime-aware actions, conviction/coverage, hysteresis, ranked attention queue, idempotent journal rows. V1 values are kept for journal comparison.
- **Daily Losers v2** — benchmark-relative drop cause, trend/stabilisation, structural plan and verdict with budgeted RSS news evidence; enables `LOSERS_PIPELINE_V2=on` (set `off` as kill switch).
- **Portfolio Risk V2** — correlation clusters, volatility, historical VaR/ES, drawdown, beta, risk contribution, effective bets and stress views. Diagnostics only; never changes sizing or stops.
- **Accounting V2** — alternative diagnostic view: FIFO lot replay, ticker-linked dividend ledger, per-currency XIRR/TWR, USD price/FX split. Average-cost accounting remains primary.
- **News & AI analysis** — provider router (ILMU first, then Gemini free models, then the deterministic report). Structured JSON path with numeric-evidence validation; invalid AI output falls back to the deterministic report.
- **Historical research** — point-in-time technical replay and historical signal outcome research endpoints.

## Architecture

| Area | Location |
| --- | --- |
| API routes (portfolio, assistant, decision, opportunities, research) | `src/routes/` (Hono variants: `*-hono.ts`) |
| Scheduled jobs (weekday snapshot, Daily Losers backfill) | `src/jobs/` |
| Deterministic calculation core | `src/calc/` |
| React frontend (Vite build) | `frontend/` |
| Previous DOM UI modules | `public/modules/` |
| Shared HTTP + Access/rate-limit middleware | `src/http.ts`, `src/middleware.ts` |
| D1 migrations | `migrations/` |
| Python reference implementations & tests | `python/` |

## Current limitations

- Combined MYR NAV requires a fresh validated USD/MYR quote; missing FX withholds combined values. The `/report` combined estimate is display-only.
- Decision Engine v2 labels and Daily Losers v2 verdicts are authoritative, but several weeks of live journal/baseline evaluation remain incomplete — no improvement or predictive edge is claimed. Historical risk and decision thresholds are descriptive starting hypotheses, not backtested edge.
- The free-tier Yahoo budget refreshes at most 12 symbols per invocation; holdings beyond it may use stored manual prices, and undated prices are not treated as valid history.
- Risk V2 requires complete combined valuation, USD/MYR history and at least 40 aligned observations; ten-day VaR/ES use square-root-of-time scaling; cash and MMFs are treated as zero-return weight.
- FIFO figures require transaction history that reconciles to current holdings; older USD trades can be completed with `/fxrate TRANSACTION_ID USD_MYR_RATE`. TWR/XIRR conventions: returns are reported per currency, never combined via today's FX.
- The optional ILMU news classifier is schema-validated, D1-cached 24h, capped at RM0.05/request and disabled by default (`AI_NEWS_CLASSIFIER=off`); audit rows never contain article body text.

## Local development

Requires Node.js 22.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run build   # tsc --noEmit
npm test        # vitest
npm run dev     # ui:build + wrangler dev
npm run ui:build
```

Python reference checks: `python -m unittest discover -s python -p 'test_*.py'`.
Authenticated API routes fail closed until Access, D1 and KV are configured.

## Deployment & security

- Cloudflare Workers Builds deploys `main` (`npm run cf:deploy` runs typecheck/tests, applies D1 migrations, then deploys). Provision a Worker, D1 `chatbot-db`, a KV namespace and a Cloudflare Access application named `sembang`; configure `ACCESS_TEAM_DOMAIN` in Worker variables. Never commit secrets or reuse other projects' resource IDs.
- Every API endpoint requires a valid Access JWT; chat writes need a same-origin Origin header. Messages are capped at 4,000 characters with an atomic D1 hourly rate limit (SHA-256-hashed subject; fails closed). Message bodies are not logged; the UI renders with text nodes only.
- Cron runs `30 0 * * mon-fri` UTC (08:30 MYT) for portfolio snapshots and Daily Losers research; it never calls AI or places orders.
- AI keys (`GEMINI_API_KEY`, `ILMU_API_KEY`) are Cloudflare Worker secrets. ILMU calls are reserved against a cumulative RM20 budget with a default RM0.35 per-request ceiling (`ILMU_BUDGET_RM`, `ILMU_MAX_REQUEST_COST_RM`). Provider logs contain model/status/attempt only, never keys, prompts or portfolio content.

## Living docs

Feature methodology, API contracts and the active Workstream B plans live in `docs/` — start with `docs/ARCHITECTURE_DECISIONS.md`, `docs/DEPLOYMENT.md` and `docs/PHASE_3_BRACKETS_TRAILING_V2.md`. `map/AGENTS.md` covers architecture tracing and change-impact work.

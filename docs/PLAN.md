# Portfolio Advisor v2 delivery status (5 December 2026)

> This is the current status for the Decision Engine v2 workstream. It supersedes older phase-status notes below where their dates or checkboxes conflict. The legacy product phases later in this file describe the original v1 build and are not the same numbering.

| Workstream | Repository status | Evidence |
|---|---|---|
| Phase 0: deterministic report safety net | Complete and merged | PR #82; eight `computeReport` regression goldens |
| Phase 1: instrument configuration and v1 journal | Complete and merged | PR #83; migrations 0011/0012, `instrument_config`, `decision_v1` idempotent journal |
| Phase 2: indicators, regimes and feature families | Complete and merged | PR #84; TypeScript and Python references |
| Phase 3: structural brackets and trailing v2 | Complete and merged | PR #85; exchange-aware ticks, structural targets and high-watermark trailing |
| Phase 4: Decision Engine v2 shadow | Complete and merged | PR #88; hard gates, score, conviction, hysteresis, journal and attention queue |
| Phase 4b: Daily Losers v2 shadow | Complete and merged | PRs #102 and #106; deterministic assessment, journal/baseline, watchlist, outcomes, basket planner and evaluation endpoint |
| Phase 5: backtest and calibration | Harness implemented; empirical run pending data | `scripts/backtest/`, metrics tests and `docs/DECISION_V2_EVALUATION.md`; no historical dataset is committed |
| Phase 6: authority switch | Not started; gated by Phase 5 | V1 remains authoritative; V2 remains shadow-only |

## Phase 5 evidence requirements

The offline runner requires a fixed 30–60 instrument universe, at least 800 daily observations per instrument, aligned SPY/^KLSE benchmarks and MYR=X history. Historical news evidence is required to measure V2 `ADD_CANDIDATE` expectancy because unknown news correctly blocks entry qualification. No synthetic test fixtures may be reported as performance evidence.

CI validates the runner's syntax and pure statistics only. Market-data download is an explicit local command and is never run in CI or the Worker. A passing CI run is not a completed backtest, and no V2 switch is authorised by Phase 5 tooling alone.

---

# Portfolio Bracket Advisor Bot — Design & Build Plan

**Target:** Cloudflare free tier + Gemini free tier, with an optional ILMU API provider funded by an explicitly approved RM20 PAYG budget and a hard application-side spend cap. The Worker itself is the chatbot: it serves the chat web page and the `/api/chat` endpoint. No Telegram. No Moomoo link in v1 (holdings are entered manually).
**For:** an implementing agent. Follow phases in order. Tick each checklist item. Do not skip acceptance tests.

> **New UI workstream:** UI-0 through UI-8 are implemented in source: mobile-first Overview, Holdings, Analysis, Position Detail TP/SL chart, Activity, Performance, audited CRUD/cash ledger, CSV import, JSON backup export, full version-1 backup restore and authenticated read-only D1 schema diagnostics. Latest-main GitHub Actions validation passed (run #46554588287, commit `c32056b6fe639adfddef8a1836cd646c247245aa`). Cloudflare production deployment, remote D1 migration status, authenticated diagnostics result, first live Cron snapshot and manual iPhone Safari QA remain unverified. No production restore or portfolio mutation has been performed.


> **Implementation status: 1 December 2026**
>
> This section is the current source of truth for delivery status. A checked item means the code, tests or live behaviour described below has been implemented and verified to the level stated. A checked item does not automatically mean the latest change is deployed to production.
>
> ### Completed
> - Exact five-position import fixture captured and regression-tested: parser, D1 upsert bindings, mocked `/holdings` output, Bursa symbol mapping and Maybank MMF NAV command. Production D1 was not modified.
> - Cloudflare Worker application, D1/KV bindings, Cloudflare Access JWT protection and same-origin API checks. The user confirmed Access sign-in works.
> - Holdings and cash command flow: create position, buy, sell, view holdings, set cash and manual NAV. User-tested AAPL creation, buy and partial sale; weighted average cost and realised P/L reconciled correctly.
> - Yahoo Finance daily OHLC retrieval, 15-minute KV caching, manual-price fallback and exchange-timezone candle dates.
> - Technical indicators: SMA/EMA, RSI, Bollinger Bands, ATR, swing levels and deterministic signal.
> - Native-currency valuation, cost basis, realised/unrealised P&L, position and cash weights, 25% concentration review, and stop-level risk scenario. USD and MYR remain separate for accounting and risk; an optional display-only combined MYR estimate is also available when both currency totals and the FX quote are complete.
> - Deterministic stop/TP brackets, reward/risk flags and separate 50% unrealised-gain lock floor.
> - Read-only position management advisor and daily-candle monitoring history, including status/level comparisons and safeguards against fabricated snapshot dates.
> - Exchange-aware market-data freshness flags, per-ticker source/as_of metadata and educational disclaimer.
> - Persistent high-watermark ATR chandelier trailing stops, including D1 state, split adjustment, position lifecycle resets and monotonic stop ratchets.
> - Optional Gemini 3.8 Flash prose-only portfolio commentary using one Interactions API call after deterministic report calculation, with numeric-claim logging and deterministic fallback.
> - ILMU-first AI routing for portfolio chat and saved per-holding reviews (`ilmu-v3.1`), task-specific model registry, RM20 D1-backed PAYG reservation/usage ledger, immediate Claw Free-plan model fallback on insufficient credit/quota, and Gemini fallback when ILMU free-plan models are unavailable. Validation passed on commit `9c8e7f8993743c26c6f229403e41806746cc1080` (TypeScript build, 300 Vitest tests, Python tests, npm audit and Wrangler dry-run); production deployment and live API-key verification remain pending.
> - Python reference implementations and unit tests for indicators, brackets, portfolio calculations, portfolio risk, management advice and monitoring history. TypeScript/Vitest tests are also included.
> - README and this plan document the current architecture and deployment workflow.
> - Weekday Cloudflare Cron Trigger configured at 00:30 UTC (08:30 Malaysia time), reusing the deterministic report pipeline for idempotent monitoring snapshots; no chat/Gemini/order side effects.
> - Display-only USD/MYR combined estimate in `/report`, using Yahoo `MYR=X` (MYR per USD), a dedicated one-hour KV cache key, exchange-timezone-aware three-calendar-day freshness validation, rate date/source disclosure and fail-closed behaviour when either native total or the rate is incomplete.
>
> - Per-holding AI reviews and saved news briefs are implemented in source: each eligible equity/ETF can generate a standalone Gemini review, store its own dated result and source-news snapshot in D1 (`holding_ai_analyses`), reopen up to 12 prior runs, and explicitly refresh news while respecting provider cooldowns. Chat history remains separate. TypeScript build passed; the latest full CI rerun and production migration/deployment remain pending.

> ### Partially complete
> - Portfolio management commands are implemented. The supplied five-position fixture is now covered by exact parser, D1-upsert binding, mocked `/holdings` output and MMF `/nav` tests; production D1 import and a live `/report` reconciliation have not been run.
> - Portfolio accounting, weights, concentration and risk remain native-currency. A separate display-only combined MYR estimate is available when both USD and MYR totals are complete and the FX quote is valid and fresh; it is not used for native-currency calculations.
> - Market data uses the latest available Yahoo daily close, not a live intraday quote. A 15-minute cache is used; exchange-aware stale-data detection is implemented, with the documented limitation that the weekday heuristic does not use an authoritative exchange-holiday calendar.
> - Monitoring history is captured by `/report` and by a weekday Cloudflare Cron Trigger at 08:30 Malaysia time. The scheduled path reuses the deterministic report pipeline and is capped at the first 12 eligible Yahoo symbols per invocation.
> - The web chat now has mobile-first layout refinements, safe Markdown/table rendering, quick-action chips, a typing indicator and session history loading. Long portfolio tables scroll horizontally without squeezing the chat layout.
> - The new mobile-first portfolio workspace is in progress: fixed bottom navigation on mobile, desktop side navigation, structured authenticated GET /api/dashboard, Overview summaries, Holdings cards, Analysis risk/concentration views and Assistant as a separate section. UI-0 audit is complete; UI-1 automated validation and deployed visual verification are tracked separately.
>
> ### Not implemented yet
> - Narrow-question Gemini function calling remains unimplemented.
> - Base-currency weights and consolidated portfolio risk; FX conversion is display-only and is deliberately excluded from accounting, allocation weights, concentration and risk calculations.
> - Beta-based concentration screening.
> - Moomoo/OpenD integration, email alerts, position sizing and order placement (order placement remains a non-goal for the read-only product).
>
> ### Validation and deployment
> - Latest Gemini prose implementation validation passed on commit `025cd61abb39965f4c6d8b26f5ea357c448dfcef` (GitHub Actions run `46474206372`), including npm audit, TypeScript build, Vitest, Python unit tests and Wrangler deploy dry-run.
> - Cloudflare Workers Builds is configured to deploy from `main`; the latest production deployment was not independently checked as part of that validation. Treat CI success and production deployment as separate statuses.
> - Daily Cron implementation CI passed on commit `49a24b9edd2246938341600f6ffdd45fe499a872` (run `46481879887`), including Wrangler dry-run; Cloudflare deployment and the first live Cron event remain unverified.
> - The production report previously showed an AAPL daily snapshot, confirming that the monitoring-history path and D1 table were live at that point.


## Plan 2 review — agreed remaining-work order

**Implementation rule:** preserve every existing [x] completion mark. Do not rewrite or refactor working code merely to match the original design sketch. Make the smallest additive change that satisfies the next acceptance criterion. Update this docs/PLAN.md in the same work item whenever a feature is completed, including tests and deployment/verification status. CI validation and production deployment are separate facts.

### Ordered backlog
1. **Five-position import acceptance test:** exact user-supplied quantities and average costs are covered by parser, D1-upsert binding, mocked `/holdings` output and MMF `/nav` tests. Do not write to production D1 without explicit approval. The remaining live acceptance is to apply the import and reconcile `/holdings` + `/report` in production; no production portfolio data has been changed. The required values are now available.
2. **compute_report orchestrator:** implement deterministic report orchestration in code, native currency only. Return separate USD and MYR totals, positions, cash/MMF allocation, brackets, management states and stop-level risk. No FX in this phase.
3. **AI provider routing and prose generation:** Gemini remains implemented in `src/ai/gemini.ts`; additive ILMU routing is implemented on `feature/ilmu-ai-provider` in `src/ai/ilmu.ts` and `src/ai/router.ts`. Portfolio analysis selects `ilmu-v3.1`; summary/classification select `ilmu-mini-v3.3`; coding tasks select `ilmu-glm-5.3-flash`. Paid requests reserve estimated cost against the RM20 D1 ledger and default RM0.35 per-request cap. On `402 billing.no_allocation` or `429 billing.token_quota_exhausted`, the provider immediately tries `nemo-super`, then `ilmu-nemo-nano` (Claw Free-plan models, access dependent), then Gemini. ILMU uses OpenAI-compatible chat completions and records returned token usage. Both providers share the portfolio safety instruction and numeric-claim guard. Validation passed on commit `9c8e7f8993743c26c6f229403e41806746cc1080` (TypeScript build, Vitest, Python tests, npm audit and Wrangler dry-run). Production deployment and live API-key verification remain pending. No Gemini behaviour is removed.
4. **Stale-data metadata:** add source and as_of per ticker, stale flag, freshness line and educational disclaimer. Initial threshold approximately three calendar days, interpreted with exchange sessions and holidays. Bursa and US must not share one simplistic holiday rule.
5. **Profit-lock trailing logic:** persist highest valid daily close since entry using the D1 monitoring-history infrastructure where appropriate. The trailing stop may only ratchet upward, never loosen automatically. Optional ATR chandelier candidate: high-watermark close minus configurable k × ATR. Define entry/reset semantics before implementation. Independently reimplement the concept; do not copy GPL Freqtrade code. Preserve the existing 50% gain-lock floor until the new trail is tested and explicitly integrated.
6. **Mobile-first UI polish:** completed first pass in `public/index.html`, `public/styles.css` and `public/app.js`. Added report headings/lists/tables, horizontal table overflow, status chips, quick-action buttons, typing indicator, Enter-to-send/Shift+Enter newline and existing session history loading. Existing API, command and Access authentication flows remain unchanged.
7. **One daily Cron Trigger:** implemented as a weekday schedule at 00:30 UTC (08:30 Malaysia time). It reuses `/report` calculation and persistence logic, performs no chat/Gemini/order actions, and uses the existing unique ticker/date upsert. No-new-candle market holidays do not create duplicate rows. The current 12-symbol per-invocation Yahoo budget cap still applies.
8. **FX last, optional and display-only:** implemented in `/report` using Yahoo `MYR=X` (USD/MYR, MYR per USD) through the existing Yahoo chart/cache layer with a dedicated one-hour cache key. It validates MYR quote currency and a positive plausible rate, assesses quote freshness in Yahoo's exchange timezone, rejects daily closes older than three calendar days or dated in the future, shows the daily-close date and whether data came from Yahoo or KV cache, and withholds the combined estimate if either currency total is incomplete or FX retrieval fails. Native-currency accounting, allocation weights, concentration, brackets and stop-risk calculations remain unchanged.

### Technical review decisions
- **History length:** code requests range=1y, interval=1d and retains up to 260 valid candles. Describe this consistently as approximately one trading year, not six months.
- **Indicators:** SMA and EMA periods 10, 20, 30 and 60 are implemented. Keep both in specification and acceptance criteria.
- **Beta:** defer beta-based concentration screening for v1. The current Yahoo chart response does not provide a reliable beta field. Do not add benchmark-beta calculations to the critical path.
- **Bursa tick sizes:** current bracket code uses a simplified MYR tick rule (RM0.001 below RM1, otherwise RM0.01). Verify the current official Bursa Malaysia tick-size table across all price bands before changing it or claiming exchange compliance. Record source and effective date, then add boundary tests.
- **Indicator parity:** retain the Python reference as the project oracle. Add fixed OHLC fixtures with Wilder RSI/ATR expected values independently generated by pandas-ta or TA-Lib; record library version and fixture provenance. The Worker must not depend on these Python libraries.
- **Optional offline research:** a separate Python backtest may compare k = 2, 2.5, 3 and reward/risk settings 1.5, 2.5 using backtesting.py. It is not part of the Worker runtime or required v1 gate.
- **Deployment evidence:** GitHub Actions success proves validation only. Record Cloudflare Workers Builds production deployment separately, with status/time or a live verification observation. Never infer production deployment from CI success.

### Completion reporting rule
For each completed item, update this plan in the same change: tick only newly verified checklist items, describe the change, list tests/results, record commit SHA, and state whether production deployment was independently verified. Never remove or reverse existing [x] marks unless the implementation is deliberately removed and the plan explains why.

---

### Position review clarity — three separate assessment lenses

- Added a mobile-first three-lens summary to the position Evidence Review:
  1. Evidence quality remains the existing 100-point completeness/freshness score and is explicitly not a probability of profit.
  2. Market condition reports the adaptive trend direction, directional agreement and recovery evidence independently of the score.
  3. Exit readiness reports the deterministic management state, whether stop/TP references are present, and clarifies that status uses the latest daily close.
- Adverse trend is not converted into a missing-data gap or hidden by a high evidence score. Exit readiness is descriptive only and does not alter the automatic stop, target, quantity or exit policy.
- Implementation is presentation-only in `public/app.js` and `public/styles.css`; no API, D1 schema, scoring weights, market indicators or trading rules changed.
- Validation: PR #57 merged to main at `92c34fd0f2dfd33597b604cb345367d1a63a9cdc`. CI and Validate both passed, including TypeScript build, unit tests, `node --check public/app.js`, npm audit, Python unit tests and Wrangler deploy dry-run. Production deployment and live iPhone verification are not yet confirmed.

## 1. Goal

A web chatbot, served entirely by a Cloudflare Worker (chat UI + API in one project), that answers questions like *"Should I set my take profit and stop loss based on my portfolio?"* with a structured report:

1. Bottom line first
2. Portfolio snapshot (positions, P&L, weights)
3. Per-position brackets (stop-loss, TP1, TP2, reward/risk) with technical read
4. Consolidated bracket sheet
5. Key rules (concentration, profit-lock ladder, currency separation)
6. Summary + one follow-up offer

### Non-goals (v1)
- No order placement. Read-only advice.
- No Moomoo/OpenD integration (planned as a later optional phase).
- No paid infrastructure or paid AI usage beyond the explicitly approved ILMU RM20 budget; ILMU must stop paid calls at the configured cap.

### Core design rule
**All numbers are computed in code (TypeScript). The configured AI provider (ILMU first, Gemini fallback) only interprets the computed results and writes prose.** AI providers must never do arithmetic or invent prices, levels, or indicators. If a number is not in the deterministic report or supplied evidence, it must not appear in the report.

---

## 2. Architecture

```
Browser (chat page, mobile-friendly)
   │  GET /            → static assets (index.html, app.js, style.css)
   │  POST /api/chat   → { message, session_id }   (auth cookie required)
   ▼
Cloudflare Worker (TypeScript)
   ├─ auth: Cloudflare Access (preferred) or passcode → signed HttpOnly cookie
   ├─ router: slash commands (/add, /sell, /holdings, /report, ...) → handled in code, no LLM
   ├─ free-text → compute report in code → one Gemini prose call
   │      ├─ compute_report()            → D1 + Yahoo + pure calculations
   │      └─ Gemini receives report JSON → prose only (no arithmetic)
   │      Optional narrow-question function calls may be added later
   ├─ D1: holdings, transactions, settings, chat_messages
   ├─ KV: market-data cache, rate-limit counters
   └─ Cron Trigger: weekday monitoring snapshots through the deterministic report pipeline
```

### Stack
| Concern | Choice |
|---|---|
| Runtime | Cloudflare Workers (TypeScript, `wrangler`) |
| Storage | D1 (holdings/transactions), KV (cache/state) |
| LLM | Gemini API (free-tier `gemini-3.8-flash`; optional `GEMINI_API_KEY` Worker secret) |
| Market data | Yahoo Finance chart endpoint via `fetch()` |
| Chat UI | Static HTML/JS served by the Worker (Workers Static Assets, `public/` folder), markdown rendered client-side |
| Auth | Cloudflare Access (free, up to 50 users) or passcode + signed cookie |
| Tests | `vitest` for pure functions |

### Free-tier constraints to respect
- Worker CPU time is small (~10 ms per request on free plan). Waiting on `fetch` does not count, but heavy loops do. Keep indicator math lean (arrays of ≤ 260 points per ticker is fine).
- The browser waits for the reply, so `/api/chat` may take several seconds (Gemini + Yahoo). Show a typing indicator in the UI. Optional: stream the final text via Server-Sent Events.
- Reports are long; render markdown tables in the UI (e.g. `marked` + `DOMPurify`, loaded from a CDN or bundled).
- Gemini free tier has per-minute and per-day limits. Cache aggressively and use ≤ 3 model calls per report.
- Subrequest limit per Worker invocation is limited on free plan (about 50). Budget fetches per report.

---

## 3. Data model (D1)

```sql
CREATE TABLE holdings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker        TEXT NOT NULL UNIQUE,      -- display ticker, e.g. NVDA, 0482
  yahoo_symbol  TEXT,                       -- e.g. NVDA, 0482.KL (NULL for manual-NAV assets)
  name          TEXT NOT NULL,
  asset_type    TEXT NOT NULL,              -- 'equity' | 'etf' | 'mmf'
  currency      TEXT NOT NULL,              -- 'USD' | 'MYR'
  qty           REAL NOT NULL,
  avg_cost      REAL NOT NULL,
  manual_price  REAL,                       -- used for 'mmf' (NAV) or when Yahoo has no data
  vol_class     TEXT NOT NULL DEFAULT 'normal', -- 'low' | 'normal' | 'high' (drives ATR multiplier)
  updated_at    TEXT NOT NULL
);

CREATE TABLE transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker      TEXT NOT NULL,
  side        TEXT NOT NULL,                -- 'buy' | 'sell'
  qty         REAL NOT NULL,
  price       REAL NOT NULL,
  fee         REAL NOT NULL DEFAULT 0,
  ts          TEXT NOT NULL
);

CREATE TABLE chat_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL,
  role        TEXT NOT NULL,                -- 'user' | 'assistant'
  content     TEXT NOT NULL,
  ts          TEXT NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- settings keys: base_currency (USD), cash_usd, cash_myr, max_loss_pct (20), rr_min (1.5)
```

Buys recompute `avg_cost` (weighted average, fees included). Sells reduce `qty` and leave `avg_cost` unchanged; delete the holding when `qty` reaches 0.

### Ticker mapping
- Moomoo style `0482.BMS` → Yahoo `0482.KL`. Rule: suffix `.BMS` → `.KL`; US tickers unchanged.
- `asset_type = 'mmf'` has no Yahoo symbol; use `manual_price` and exclude it from stop/TP logic.

---

## 4. Tool contracts (Gemini function declarations)

All tools return compact JSON. Include `as_of` (ISO timestamp) and `source` (`yahoo` | `cache` | `manual`) so the report can state data freshness.

| Tool | Args | Returns |
|---|---|---|
| `get_portfolio` | none | positions[], cash, base_currency |
| `get_market_data` | `ticker` | last, prev_close, day_change_pct, 52w_high/low, beta (if available), 1y daily OHLCV summary (last 60 bars), as_of, source |
| `get_fx` | `pair` (e.g. `USDMYR`) | rate, as_of | (planned Gemini function-calling tool; not implemented. Current `/report` FX display uses `src/data/fx.ts` directly.)
| `compute_report` | `scope`: `all` or `ticker` | full computed report object (see §5). Calls the other functions internally, so Gemini normally needs only this one |

**Preferred flow:** Gemini calls `compute_report` once, receives everything, then writes prose. Fewer model round trips, fewer failure points. Keep the other tools for narrow questions ("what's NVDA's RSI?").

---

## 5. Computation modules (pure functions, unit-tested)

File: `src/calc/*.ts`. No I/O inside these.

### 5.1 Indicators (from daily closes/highs/lows)
- SMA and EMA (10, 20, 30, 60)
- RSI(14) (Wilder smoothing)
- Bollinger(20, 2σ): mid, upper, lower
- ATR(14) (Wilder), and `atr_pct = ATR / last`
- 20-day swing low / swing high
- Composite signal (simple, documented): count of bullish vs bearish among {RSI<30 bullish-oversold, RSI>70 bearish-overbought, price>SMA20, price>SMA60, price<BB lower bullish-reversion, price>BB upper bearish}; output `bullish_count`, `bearish_count`, `label` (Positive / Neutral / Negative).

### 5.2 Portfolio
- Position value, cost basis and realised/unrealised P&L are calculated in each position's native currency.
- Position and cash weights use the total value in that same currency, including cash and MMFs. Assert the allocation totals are consistent in tests.
- Stop-level portfolio risk and concentration checks are calculated independently per currency; no USD/MYR addition is performed in these calculations.
- Optional display-only combined MYR estimate is implemented separately in `/report`; it does not feed back into position values, weights, P&L, concentration or risk. Beta-based screening is deferred for v1.

### 5.3 Bracket rules (defaults, configurable in `settings`)
For each equity/ETF position:

```
k          = 2.0 (vol_class low) | 2.5 (normal) | 3.0 (high)
volStop    = last − k × ATR14
techStop   = swingLow20 − 0.25 × ATR14
stop       = min(volStop, techStop)                // the wider one, so noise doesn't trigger it
stop       = max(stop, last × (1 − max_loss_pct))   // cap loss at max_loss_pct (default 20%)
risk       = last − stop
TP1        = min(last + rr_min × risk, nearest resistance above last)   // resistance = BB upper, SMA30, 52w high
TP2        = min(last + 2.5 × risk, 52w high) if > TP1 else last + 2.5 × risk
RR_TP1     = (TP1 − last) / risk
RR_TP2     = (TP2 − last) / risk
```
- Round to the instrument tick size. Current code uses 0.01 for USD and MYR prices >= RM1, and 0.001 for MYR prices < RM1. Verify against the current official Bursa Malaysia tick-size table before claiming full Bursa compliance.
- If `RR_TP1 < 1.0`, set `flag: "weak_reward_risk"` and the report must say so plainly.
- If `stop >= last` or `TP1 <= last`, drop the bracket and set `flag: "no_valid_bracket"`.
- Money-market funds: `bracket: null`, reason `"cash-equivalent"`.
- Also output stop and TP distances as % vs last **and** vs avg cost.

### 5.4 Worst case
- Sum of (stop − avg_cost) × quantity per eligible equity/ETF position, reported separately in each native currency with a per-currency portfolio percentage.
- Exclude MMFs. Mark a currency result incomplete if any eligible position lacks a valid stop or the currency portfolio value is incomplete.
- Do not convert or combine these risk scenarios using the optional display-only FX estimate.

---

## 6. Gemini integration

- Endpoint: `https://generativelanguage.googleapis.com/v1beta/interactions`, key sent via `x-goog-api-key` header; model `gemini-3.8-flash`. This is a prose-only Interactions API request, not a tool/function-calling loop.
- Primary v1 flow: calculate compute_report in code first, then send the user question, system prompt and complete computed report JSON in one provider request (ILMU first, Gemini fallback). The model writes prose only and does not call tools or calculate numbers. Keep function calling out of this primary flow; it may be introduced later for narrow questions.
- Temperature low (≈0.2). 
- On Gemini error/429: reply with the computed numbers as a plain template (see §7 fallback) so the user still gets value.

### System prompt (store in `src/prompt.ts`)
```
You are a portfolio risk assistant. You never calculate, estimate or recall numbers yourself.
Every price, percentage, weight, indicator and level you state MUST come from tool results.
Always call compute_report before giving stop-loss or take-profit advice.
Write the answer in this order, using markdown tables for numeric data:
1. "Bottom Line Up Front" (2-4 sentences)
2. Portfolio Snapshot (table: ticker, qty, avg cost, last, P&L, return, weight)
3. Position-by-position brackets (table per position: stop, TP1, TP2, R/R, rationale; then a 2-3 sentence technical read)
4. Consolidated Bracket Sheet (one table)
5. Three rules that matter (concentration, profit-lock ladder, currency separation) — only those that apply
6. Summary, including the worst-case loss if all stops trigger
7. End with one offer for a follow-up.
State data source and as_of time. If a flag like weak_reward_risk or no_valid_bracket is present, say so plainly.
This is educational analysis, not licensed financial advice; say so in one short line at the end.
Do not add positions or data that are not in the tool output.
```

---

## 7. Chat interface (Worker-served web app)

### UI (`public/`)
- Single page: message list, input box, send button, typing indicator. Mobile-first, light/dark via `prefers-color-scheme`.
- Renders assistant markdown (tables must render and scroll horizontally on small screens).
- Quick-action chips: **Full report**, **Holdings**, **Worst case**, **Help** (they send the matching slash command).
- Keeps `session_id` in `localStorage`; loads last 30 messages from `GET /api/history`.
- Sends `POST /api/chat` with `{ message, session_id }`; displays `{ reply, meta: { source, as_of } }`.

### API
| Route | Purpose |
|---|---|
| `GET /` | Static chat page |
| `POST /api/login` | Passcode login (only if not using Cloudflare Access); sets signed HttpOnly, Secure, SameSite=Strict cookie |
| `POST /api/chat` | Run command or agent loop, return reply |
| `GET /api/history?session_id=` | Last N messages |
| `GET /health` | Liveness |

### Security
- **Preferred:** put the Worker behind **Cloudflare Access** (Zero Trust free plan) with a one-time-PIN email policy for the owner's email. The Worker also verifies the `Cf-Access-Jwt-Assertion` header.
- **Alternative:** single passcode in secret `APP_PASSCODE`; compare in constant time; issue an HMAC-signed cookie (secret `COOKIE_SECRET`, 7-day expiry). Lock out after 5 failed attempts per IP for 15 min (KV).
- All `/api/*` routes reject unauthenticated requests with 401.
- Per-session rate limit in KV (e.g. 30 messages/hour).
- Strict CORS: same-origin only. Add `Content-Security-Policy` allowing only own scripts (plus the markdown CDN if used).
- Never log message bodies containing portfolio data at info level.

### Commands (typed in the chat, handled in code, no LLM)
| Command | Behavior |
|---|---|
| `/holdings` | Show table of holdings |
| `/add TICKER QTY PRICE [FEE]` | Record buy, update avg cost |
| `/sell TICKER QTY PRICE [FEE]` | Record sell |
| `/newpos TICKER YAHOO_SYMBOL TYPE CCY NAME` | Create a holding definition |
| `/nav TICKER PRICE` | Set manual price (money-market NAV) |
| `/cash USD\|MYR AMOUNT` | Set cash balance |
| `/import` + CSV text | Bulk load: `ticker,yahoo_symbol,name,type,ccy,qty,avg_cost,vol_class` |
| `/report` | Run full report without needing free-text |
| `/help` | Command list |

Free-text messages first trigger deterministic report calculation, then one Gemini prose-generation call.

### Fallback template (no LLM)
When Gemini is unavailable, `/report` renders a markdown table of snapshot + brackets from `compute_report`, prefixed "AI commentary unavailable".

---

## 8. Repository layout

```
/
├─ wrangler.toml           # assets directory = ./public, D1 + KV bindings
├─ package.json
├─ schema.sql
├─ public/
│  ├─ index.html           # chat page
│  ├─ app.js               # fetch /api/chat, render markdown
│  └─ style.css
├─ src/
│  ├─ index.ts             # router: /api/*, auth, scheduled handler
│  ├─ auth.ts              # Access JWT check or passcode + cookie
│  ├─ chat.ts              # command router + agent entry, history
│  ├─ agent.ts             # Gemini loop + tool dispatch
│  ├─ prompt.ts
│  ├─ tools.ts             # tool declarations + implementations
│  ├─ data/yahoo.ts        # chart fetch, symbol mapping, KV cache
│  ├─ data/db.ts           # D1 queries
│  └─ calc/
│     ├─ indicators.ts
│     ├─ portfolio.ts
│     ├─ brackets.ts
│     └─ report.ts         # orchestrates compute_report
└─ test/
   ├─ indicators.test.ts
   ├─ portfolio.test.ts
   └─ brackets.test.ts
```

### Secrets & config
```
wrangler secret put GEMINI_API_KEY
wrangler secret put APP_PASSCODE       # only if not using Cloudflare Access
wrangler secret put COOKIE_SECRET      # only if not using Cloudflare Access
vars: GEMINI_MODEL, ACCESS_TEAM_DOMAIN + ACCESS_AUD (if using Access)
bindings: DB (D1), CACHE (KV)
```

---

## 9. Phases & checklists

### Phase 0 — Accounts & scaffolding
- [x] Cloudflare account and Worker project provisioned
- [x] Optional Gemini API key setup documented for Cloudflare Worker secret `GEMINI_API_KEY` (actual secret configuration remains owner action)
- [x] TypeScript project and Vitest configured
- [x] Configure static assets (`public/`) in `wrangler.toml`
- [x] Create D1 database and KV namespace; add bindings
- [x] Apply database migrations to remote D1 through the deployment workflow
- [x] Set Access vars and bindings in `wrangler.toml` (Gemini secret remains pending)

**Done when:** `wrangler dev` serves a placeholder page at `/` and returns 200 on `/health`.

### Phase 1 — Chat shell + auth
- [ ] Full mobile polish, typing indicator, quick-action chips and safe Markdown/table rendering
- [x] Authenticated `POST /api/chat` command handling (initial echo milestone superseded by command routing)
- [x] Cloudflare Access JWT verification
- [x] KV rate limiting
- [x] Chat history saved to D1; `GET /api/history`
- [x] Worker deployed to `*.workers.dev`; user confirmed Access sign-in works

**Done when:** an authenticated browser can chat (echo) and reload history; an unauthenticated request to `/api/chat` returns 401; the page is usable at phone width.

### Phase 2 — Holdings management
- [x] D1 access layer and portfolio persistence
- [x] `/newpos`, `/add`, `/sell`, `/holdings`, `/nav`, `/cash`, `/import`, `/help` command handlers
- [x] Weighted-average cost logic with fees
- [x] Ticker mapping `.BMS → .KL`
- [x] Input validation and command error handling

**Status:** Core command flow and buy/sell accounting are implemented. AAPL position creation, 10-share buy, 3-share sale and resulting 7-share holding were user-tested; transaction replay produced USD 58.70 realised gain. A five-position synthetic import contract test now verifies CSV parsing, Bursa symbol mapping, MMF null-symbol handling and five D1 upsert bindings. The real five-position portfolio acceptance test remains pending because historical context does not contain SPUS/MMF quantities or average costs; known historical quantities are 0480.KL 1,000, 0482 2,100 and NVDA 100, but their average costs are also unavailable.

### Phase 3 — Market data
- [x] Yahoo chart fetch (1y daily) for US and `.KL` symbols, with User-Agent header, timeout and error handling
- [x] Parse daily OHLC, drop null/invalid bars; missing-data errors are isolated per holding
- [x] KV cache with 15-minute TTL
- [x] Fallback to `manual_price` when Yahoo has no data
- [x] Detect stale data explicitly with exchange-aware freshness metadata
- [ ] Add FX `USDMYR` (or `MYR=X`) with cache

**Partially complete:** `/report` retrieves the latest available daily close and requests one year of daily OHLC history, retaining up to 260 valid candles, cached for 15 minutes. A request refreshes at most 12 symbols to stay within the free Worker request budget. A display-only combined MYR estimate is implemented in Phase 8; FX-converted accounting, weights and risk remain unimplemented. Exchange-aware stale-data detection is implemented; the report uses the latest available daily close, not an intraday quote.

### Phase 4 — Calculation engine (pure functions)
- [x] Indicators (SMA/EMA 10, 20, 30, 60; Wilder RSI(14); Bollinger(20, 2σ); Wilder ATR(14); 20-bar high/low; composite signal)
- [ ] Base-currency portfolio math/weights with FX conversion; current position weights and risk remain native-currency. The separate display-only combined MYR estimate is implemented in Phase 8.
- [x] Deterministic bracket rules (ATR stop, capped max loss, resistance-aware TP1/TP2, reward/risk flags, native tick rounding, separate 50% unrealised-gain lock floor)
- [x] Native-currency worst-case loss at all current equity/ETF stops, with incomplete-data safeguards
- [x] `compute_report` orchestrator returning one JSON object
- [x] Vitest fixtures for rising/flat markets, insufficient history, malformed candles, ATR gaps and bracket edge cases; Python standard-library reference checks

**Partially complete:** native-currency valuation, position weights, concentration review and stop-level worst-case loss are implemented and tested separately for USD and MYR. FX-converted accounting/weights/risk and beta-based concentration screening remain unimplemented; a separate display-only combined MYR estimate is implemented in Phase 8. The deterministic native-currency report orchestrator is implemented. Native-currency brackets and risk summaries are shown per position/currency.

### Phase 4.5 — Position management advisor
- [x] Deterministic read-only position states: stop breached/watch, TP1/TP2 reached, protect gains, review weak reward/risk, monitor
- [x] Partial-profit prompt at TP1 without imposing a fixed trim percentage
- [x] Negative signal and overbought RSI shown as cautions, never automatic sell signals
- [x] Python reference implementation and standard-library tests
- [x] Report integration; no order placement or automatic holdings changes

### Phase 5 — Gemini prose generation
- [x] Verify current Gemini model name and Interactions API request/response schema against official Google documentation
- [x] Send precomputed report JSON and user question in one model call; Gemini writes prose only
- [x] System prompt explicitly forbids arithmetic, invented levels and unsupported numerical claims
- [x] Error handling: 429/5xx/timeout/invalid response returns deterministic report template
- [x] Numeric guardrail logs values in prose not represented in computed report JSON
- [x] Keep tool/function calling out of the initial flow; defer narrow function calls
- [x] Keep Gemini API key in optional Worker secret; no key in source or wrangler.toml
- [x] Keep Gemini free of a separate per-user quota for this single-owner deployment; retain the general API protection limit

**Completed 1 December 2026:** Added `src/ai/gemini.ts` using the current `v1beta/interactions` REST endpoint and `gemini-3.8-flash`. The free-text route first executes the existing `/report` pipeline and passes the resulting `ComputedReport` plus the user's question to one model call. No tool declarations, grounding, or second model turn are used. The system instruction restricts Gemini to explaining existing report facts and forbids new calculations, prices, levels, or trade instructions. A numeric-claim guard logs output numbers not found in the serialized report JSON. HTTP errors (including 429/5xx), timeout and invalid output return the existing deterministic report text. No API key is stored in the repository; set `GEMINI_API_KEY` as a Cloudflare Worker secret to enable the feature. Added `test/gemini.test.ts` for one-call behaviour, payload, API-key header, provider-error fallback, missing key and numeric guard. README updated. GitHub Actions run `46474206372` passed on commit `025cd61abb39965f4c6d8b26f5ea357c448dfcef` (npm audit, TypeScript build, Vitest, Python reference tests and Wrangler deploy dry-run). This is CI validation only; Cloudflare production deployment and `GEMINI_API_KEY` secret configuration are not verified. Google documents the Interactions API as the current interface and lists Gemini 3.8 Flash with free standard input/output pricing; free-tier data may be used to improve Google products.

### Phase 5.2 — Gemini model failover, retries and provider diagnostics
- [x] Read KitaNotes `worker/ai.ts` and its documented free-model allowlist/failover policy; adapt the pattern to Sembang's Interactions API rather than copying the GenerateContent adapter.
- [x] Add ordered primary/fallback model selection with de-duplication and strict free-model allowlisting; reject unknown or unapproved model names.
- [x] Fail over on model-not-found (404), quota/rate-limit (403 quota or 429), timeout/network failure and transient server errors; stop immediately on authentication/permission and non-retryable request errors.
- [x] Retry transient 5xx/408 and network failures once on the same model with a short bounded delay; do not repeat quota-limited 429 requests.
- [x] Parse standard `Retry-After` seconds/date and Gemini `retryDelay`; cap the reported delay and avoid sleeping through long provider cooldowns inside a Worker request.
- [x] Log model, HTTP status, attempt, error category and retry delay only; never log API keys, prompts or portfolio JSON.
- [x] Keep deterministic report fallback when all approved models fail or return invalid output.
- [x] Remove Gemini-specific per-user throttling because this is a single-owner deployment; retain the general 30-requests-per-hour chat API protection.
- [x] Add tests for candidate ordering/allowlist, 403/429 quota failover, transient retry, 404 skip, 401 stop, quota exhaustion and retry-after reporting.
- [x] Keep migration `0004_gemini_request_limits.sql` as historical schema only; application no longer reads or writes its quota table. No paid model fallback.

**Updated 1 December 2026:** Adapted KitaNotes' model-candidate strategy to Sembang's Gemini Interactions API. Default primary is `gemini-3.8-flash`; free fallbacks are `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-2.5-flash-lite` and `gemini-2.5-flash`. `GEMINI_MODEL` and comma-separated `GEMINI_MODEL_FALLBACKS` Worker variables may reorder only approved models; unknown names are ignored. 404 skips a missing model; 403 quota and 429 immediately fail over without repeating the exhausted model; transient 408/5xx and network failures get one bounded same-model retry where safe. The adapter parses `Retry-After` and Gemini `retryDelay`, but never waits through a long provider cooldown inside a Worker request. 401/permission errors stop immediately. Structured logs contain only model/status/attempt/retry metadata. The user subsequently requested removal of Gemini-specific per-user throttling because this is a single-owner deployment. That limit and its helper/tests have been removed; the general 30-request-per-hour chat API protection remains. Migration `0004_gemini_request_limits.sql` is retained to avoid rewriting migration history, but the application no longer uses its table. GitHub Actions run `46476397552` passed on the earlier implementation; the removal change requires a fresh CI run. Production Worker deployment and live Google provider failover remain unverified. Provider diagnostics are available in Cloudflare Workers & Pages → sembang → Observability → Logs by filtering `[gemini]`.

### Phase 6 — Hardening
- [x] Per-chat rate limiting in KV (best-effort under concurrent requests; stronger atomicity remains a hardening item)
- [ ] Structured logging (no secrets, no full portfolio dumps)
- [ ] Optional: SSE streaming of the final answer
- [x] Timeout and error handling for Yahoo market-data fetches (review other fetches individually before claiming universal coverage)
- [x] Per-ticker source and `as_of`, stale-data flag with exchange-aware session handling, report freshness line
- [x] Educational disclaimer line present
- [x] README with setup steps, current capabilities and command list

**Done when:** simulated Yahoo failure, Gemini 429, and bad user input all produce a graceful message.

### Phase 7 — Optional extras (after v1 is stable)
- [x] One weekday Cron Trigger for idempotent monitoring snapshots; reuses `/report` snapshot logic (alerts remain separate; see Phase 7.1)
- [ ] "What if all stops trigger" scenario command
- [ ] Simple position-sizing helper (risk-per-trade %)
- [ ] Moomoo bridge (OpenD + small API behind Cloudflare Tunnel) as an alternate `get_portfolio` source, with fallback to D1

---

## 10. Acceptance test script (end to end)

1. `/import` the 5 positions → `/holdings` matches.
2. `/cash USD 2.92` → cash appears in the snapshot.
3. `/report` → native-currency weights include cash/MMF in each currency denominator; USD and MYR remain separate; show stop-level worst-case loss per currency and mark it incomplete if any eligible position lacks a valid stop.
4. Free-text "should I set my take profit and stop loss?" → same numbers as `/report`.
5. Disable Yahoo (bad symbol) → report notes missing data for that ticker; others still render.
6. Force Gemini failure → plain-text fallback report is returned.
7. Unauthenticated call to `/api/chat` → 401; wrong passcode 5× → lockout.

## 11. Known pitfalls
- Yahoo is unofficial: endpoints can change or rate-limit. Keep the fetch layer isolated in `data/yahoo.ts`.
- Bursa small caps can have gaps and thin data; ATR may be extreme. Respect the `max_loss_pct` cap and flag instead of forcing a bracket.
- Beta is deferred for v1 because it is not reliably available in the current chart response; do not infer it. P/E is also omitted unless a reliable source is added.
- Mixed currencies: always convert explicitly; never sum MYR and USD directly.
- Do not let the LLM round, convert or re-derive numbers.
- This is educational output, not licensed investment advice.


### Phase 4.6 — Position monitoring history
- [x] Add D1 daily snapshot table with a unique ticker/date key and index
- [x] Persist one snapshot per ticker per daily candle; repeated reports are idempotent
- [x] Show the latest five daily snapshots with status, close, stop, TP1, TP2 and gain-lock floor
- [x] Detect status transitions, close percentage changes, stop tightening/loosening and target changes
- [x] Add TypeScript and Python reference tests
- [x] Keep the feature read-only; no order placement or holding mutation
- [x] Record only valid dated Yahoo daily candles; update an existing ticker/date snapshot when refreshed instead of fabricating a date for manual fallback prices


### Phase 4.7 — Portfolio allocation and stop-level risk
- [x] Position and cash weights per native currency, with cash included in the allocation denominator
- [x] Concentration review for any priced position above 25% of its currency portfolio
- [x] Stop-level portfolio risk scenario per currency, with missing-stop safeguards
- [x] Exclude MMFs from equity/ETF stop-risk calculations
- [x] Python reference implementation and TypeScript/Python tests
- [x] Document that USD and MYR totals are not combined
- [ ] FX-converted allocation and consolidated base-currency risk (separate future phase)


### Phase 4.8 — Profit-lock trailing stop
- [x] Define position entry/high-watermark reset semantics, including added shares and reopened positions
- [x] Persist highest valid daily close since tracking began in a dedicated D1 table without altering existing monitoring-history rows
- [x] Calculate a ratcheting stop that cannot automatically loosen within a position lifecycle
- [x] Implement ATR chandelier candidate: highest daily close minus 2.5 × ATR(14), with multiplier stored per position
- [x] Combine technical stop, chandelier candidate and prior stop using the highest valid level; effective stop feeds management advice and stop-level portfolio risk. Existing 50% gain-lock remains separate; TP targets are not silently rewritten.
- [x] Add independent Python reference and TS/Python tests for monotonic ratchet, missing ATR, out-of-order candles, added shares, changed cost basis, partial/full exits and split adjustments
- [x] Independently implement the concept; no GPL Freqtrade source copied

**Completed 1 December 2026:** Added `migrations/0003_position_trailing_state.sql`, pure state machine `src/calc/trailing.ts`, Yahoo split-event extraction, D1 persistence and report integration. The highest valid daily close is tracked from the first valid candle observed after deployment; historical entry highs are not invented. A buy/addition or changed average cost resets the watermark reference to the current close but retains the prior stop, so the effective stop does not move down. Partial sales preserve the watermark. Full sales delete the state in the same D1 batch as position closure; reopening starts a fresh lifecycle. Yahoo split ratios rescale prior watermark and stop before comparison. Missing candles leave state unchanged and out-of-order candles are ignored. Effective stop is max(technical stop, chandelier candidate, prior effective stop) and is used by the advisor, monitoring history and native-currency stop-risk calculation. The existing 50% gain-lock remains separate and TP targets are not silently rewritten. Added `test/trailing.test.ts` and `python/trailing_reference.py` / `python/test_trailing_reference.py`. README updated. GitHub Actions run `46473007122` passed on commit `e324f773f81c7f47f1cbb0d5fde3edb9197f4dbf` (npm audit, TypeScript build, Vitest, Python unit tests and Wrangler dry-run). This is CI validation only; Cloudflare production deployment and remote D1 migration application were not independently verified.

### Phase 4.9 — Indicator parity and tick-size verification (planned)
- [ ] Add fixed OHLC fixtures with Wilder RSI/ATR expected values independently generated by pandas-ta or TA-Lib; record library/version and fixture provenance
- [ ] Confirm Python reference outputs against fixtures; Worker remains independent of pandas/pandas-ta/TA-Lib
- [ ] Verify current official Bursa Malaysia tick-size bands and effective date; add tests at every price-band boundary
- [ ] Keep optional backtesting.py parameter comparison outside Worker/runtime and outside v1 acceptance gates


#### Five-position import acceptance progress (1 December 2026)
- [x] Receive the user's exact five-position fixture: SPUS, NVDA, 0482, 0480 and Maybank Retail Money Market-I.
- [x] Replace the synthetic import fixture with the supplied quantities and average costs; verify all five parser rows and exact D1 upsert bindings.
- [x] Verify `.BMS → .KL` mapping and that the MMF Yahoo symbol is null.
- [x] Verify the resulting five rows are rendered by the `/holdings` command in the mocked-D1 acceptance test.
- [x] Verify the supplied MMF NAV is accepted by `/nav 18003765.FD 1.0169`.
- [ ] Run the import against production D1 and reconcile a live `/report`. Production holdings have not been changed by this test.
- **Import mapping:** SPUS (ETF, USD, 15.0997 @ 55.308); NVDA (equity, USD, 3 @ 156.42); 0482 (equity, MYR, 2,100 @ 0.55); 0480 (equity, MYR, 2,900 @ 0.39); 18003765.FD (MMF, MYR, 2,507.8502 @ 1.01).
- **Assumption:** the import schema requires a volatility class, which was not supplied; the test fixture uses `normal` for all five rows. This does not alter the supplied quantity or cost values.
- **Price reconciliation:** supplied market prices are comparison references, not import fields. The MMF current NAV can be entered separately with `/nav` after import; equity/ETF prices continue to come from Yahoo with manual fallback.\n- **Validation:** GitHub Actions run `46467657992` passed on commit `0c1fdae0bbac637c5d3a9c54902e6b9dfe21ac6f` (build, Vitest, Python tests, Wrangler dry-run). No production deployment was performed or independently verified for this test-only change.

### Phase 4.10 — Report orchestrator
- [x] Implement deterministic computeReport orchestration in code, native currency only
- [x] Return per-currency totals, cash/MMF allocation, position metrics, market-data source/as_of, indicators, brackets, management states and stop-level risk
- [x] Preserve incomplete-data safeguards and never combine USD/MYR in this phase
- [x] Python reference/contract fixtures and TypeScript integration tests

**Completed 1 December 2026:** Added pure `src/calc/report.ts` composition and wired `/report` to use its structured result. Market fetching and D1 snapshot persistence remain at the Worker boundary; existing indicator, bracket, transaction replay, history and risk formulas were retained. The returned object includes per-position portfolio values, source and candle date, indicators, bracket, read-only management advice, native-currency summaries, concentration flags, stop-level risk and completeness counts. Added `test/report.test.ts` plus independent standard-library `python/report_reference.py` and tests. README updated. GitHub Actions run `46469703039` passed on commit `6e415a03b80e28cf610d4871e31c390380457f12` (npm audit, TypeScript build, Vitest, Python unittest, Wrangler dry-run). This is CI validation only; Cloudflare production deployment was not independently verified.

### Phase 5.1 — Stale-data and freshness metadata
- [x] Record source, as_of and exchange timezone per ticker in report output
- [x] Flag stale candles using exchange-local completed weekday sessions; two missed sessions trigger a stale flag, weekends excluded and one weekday holiday tolerated
- [x] Assess Bursa and US freshness independently using each Yahoo exchange timezone
- [x] Add report-level freshness line, per-ticker freshness table and educational disclaimer

**Completed 1 December 2026:** Added pure `src/calc/freshness.ts` and integrated freshness metadata into `computeReport` and the `/report` output. Each market position now shows source, exchange-local candle date, exchange timezone, calendar age, missed weekday sessions and freshness status. Manual fallback/unavailable data is marked unknown rather than fresh; MMFs are not treated as exchange-traded equity candles. A report-level stale/unknown summary and educational disclaimer are included. The heuristic counts weekdays after the last candle through the current exchange-local day only after 18:00 local time, excludes weekends, and uses a two-missed-session threshold to tolerate one weekday holiday. It does not have an authoritative holiday calendar and explicitly documents that limitation. Added TypeScript and independent Python standard-library tests for US/Bursa timezone examples, weekend handling, one weekday holiday tolerance and undated data. README updated. GitHub Actions run `46471076148` passed on commit `15fb65fa4fccdf5d3b928fbc87a9c9bd93c457f7` (npm audit, TypeScript build, Vitest, Python unittest and Wrangler dry-run). This is CI validation only; Cloudflare production deployment was not independently verified.

### Phase 7.1 — Automatic monitoring snapshots
- [x] Add one weekday Cloudflare Cron Trigger at 00:30 UTC, idempotent per ticker/candle
- [x] Reuse the existing `/report` calculation and snapshot persistence pipeline
- [x] Record only valid dated Yahoo candles; repeated same-candle runs update the existing ticker/date row
- [ ] Verify Cloudflare production deployment separately from GitHub CI

**Implemented:** see Phase 6.2 above. CI validation passed on code commit `49a24b9edd2246938341600f6ffdd45fe499a872`; production deployment and first live Cron event remain unverified.

### Phase 8 — Optional FX display (last)
- [x] Fetch Yahoo `MYR=X` through the existing Yahoo fetch/cache layer with a dedicated one-hour cache key
- [x] Verify quote direction, MYR denomination and exchange-timezone-aware freshness before use
- [x] Show optional combined MYR estimate only when both native totals and FX are valid and fresh
- [x] If FX is missing/stale or a native total is incomplete, withhold the combined estimate and retain separate native totals
- [x] Keep native-currency brackets, allocation weights, concentration and stop-risk calculations unchanged

**Implemented:** see Phase 6.3 above. TypeScript and Python reference tests cover conversion, invalid/incomplete inputs, cache TTL and freshness. Production deployment and a live FX fetch remain unverified.


### Phase 6.1 — Mobile-first chat and report UI polish
- [x] Refresh the chat shell for the Sembang product identity and remove the outdated financial-analysis-later placeholder
- [x] Add safe DOM-based rendering for report headings, paragraphs, lists, inline emphasis/code and Markdown tables
- [x] Make wide portfolio tables horizontally scrollable on mobile without shrinking the chat panel
- [x] Add contextual status chips for position states and market freshness labels
- [x] Add quick actions for /report, /holdings and /help
- [x] Add an accessible typing indicator while the API/Gemini request is processing
- [x] Improve mobile composer sizing, Enter-to-send, Shift+Enter newline and disabled/loading feedback
- [x] Preserve existing session-history loading, API routes, commands and Cloudflare Access authentication
- [x] Add a Node syntax check for the browser app to GitHub Actions validation

Completed 1 December 2026: Updated the public chat interface in three files. `public/app.js` renders the report's plain-text Markdown tables into semantic tables using DOM nodes and `textContent` rather than injecting report content as HTML; wide tables scroll horizontally. It also renders headings, lists, emphasis and inline code, adds status chips, quick actions, typing feedback, keyboard submission and clear request-error messages. `public/index.html` now uses the Sembang identity and accurately describes the existing portfolio/report capabilities. `public/styles.css` adds mobile-first spacing, safe-area handling, responsive composer and report-table styles, readable chips and reduced-motion support. The Worker API and portfolio calculations were not changed. CI now runs `node --check public/app.js` in addition to existing build, Vitest, Python and Wrangler dry-run checks. This is the first UI polish pass; visual verification on a physical iPhone and production deployment are still outstanding.


### Phase 6.2 — Automated weekday monitoring snapshots
- [x] Add one Cloudflare Cron Trigger at 00:30 UTC, Monday to Friday (08:30 Malaysia time)
- [x] Reuse the existing deterministic report pipeline to calculate brackets, update trailing state and persist dated monitoring snapshots
- [x] Keep the scheduled path separate from chat history and Gemini calls
- [x] Preserve idempotent ticker/date history upserts; no extra D1 migration is required
- [x] Add scheduled-handler tests for successful execution and missing-D1 failure
- [x] Document timezone, exchange-holiday limitations and the 12-symbol Yahoo refresh cap

Implemented 1 December 2026. The Worker now handles Cloudflare scheduled events and runs the existing `/report` pipeline directly. This records only valid, dated Yahoo candles and updates the existing trailing-state/history tables; the unique `(ticker, as_of_date)` key prevents duplicate rows when exchanges are closed and the same candle is seen again. The schedule is 00:30 UTC on weekdays, equivalent to 08:30 Malaysia time. No chat messages, Gemini calls or trades are triggered. The current free-budget guard refreshes at most 12 eligible Yahoo symbols per invocation, so positions beyond that cap are not automatically refreshed by a single run. GitHub Actions validation passed on commit `49a24b9edd2246938341600f6ffdd45fe499a872` (run `46481879887`): npm audit, TypeScript build, browser JavaScript syntax check, Vitest (including the scheduled-handler tests), Python reference tests and Wrangler deploy dry-run all succeeded. This validates configuration and code, not a production deployment. Production activation still depends on Cloudflare Workers Builds and has not yet been confirmed.


**Cron syntax note:** Cloudflare numbers weekdays with Sunday = 1 and Saturday = 7, so the schedule deliberately uses `mon-fri` rather than a numeric `1-5` range. This avoids accidentally running Sunday through Thursday.


### Phase 6.3 — Display-only USD/MYR conversion
- [x] Reuse Yahoo Finance chart retrieval for `MYR=X` (USD/MYR, MYR per USD)
- [x] Add a dedicated one-hour cache key while retaining the existing 15-minute stock cache default
- [x] Validate MYR quote currency, positive plausible rate and exchange-timezone-aware daily-close freshness (maximum three calendar days) before conversion
- [x] Show converted USD value, native MYR value, combined MYR estimate, FX source and exchange-local daily-close date
- [x] Withhold combined estimate when either native-currency total is incomplete or FX is unavailable
- [x] Keep native holdings, P/L, brackets, concentration and stop-risk calculations unchanged
- [x] Add TypeScript and independent Python reference tests

Implemented 1 December 2026. Added `src/data/fx.ts` and a configurable cache TTL in the existing Yahoo fetcher. The USD/MYR pair is Yahoo `MYR=X`, confirmed as USD/MYR quoted in MYR per USD. The FX quote is cached for 3,600 seconds under a cache key that includes the requested TTL; ordinary equity/ETF Yahoo cache remains 900 seconds. Freshness compares the quote's exchange-local candle date against the current date in the same exchange timezone. Added a pure display-conversion helper, TypeScript tests for conversion, incomplete inputs, quote validation, three-calendar-day freshness and cache TTL, plus a Python standard-library reference and tests. A follow-up corrected the ISO date validation pattern, made freshness timezone-aware and isolated the FX cache key from the standard 15-minute key. `src/portfolio.ts` adds an indicative combined MYR section only when both USD and MYR totals are complete and the rate is valid. This value is not fed back into `computeReport`, brackets, portfolio weights, concentration or stop-risk. README and this plan updated. Production deployment is not yet independently verified.

**Validation:** code validation passed on commit `c4bc4323ca64fc6ff26dacbc3961d84d6473d2f0` (GitHub Actions run `46484092544`): npm audit, TypeScript build, browser JavaScript syntax check, all Vitest tests, all Python reference tests and Wrangler deploy dry-run succeeded. The later plan and README reconciliation is included through plan commit `7f1c4b9eb3ac8ab47ce81e36b2edf57910ed69ae` and README commit `57373f7a326e59d7c93fa1220eed737cf01fd754`; latest-main validation run `46484502117` was still in progress at the time of this update. No production D1 writes or migrations are required for this phase.


**Final validation record:** the final documentation commit is recorded above; its GitHub Actions run is the source of truth for TypeScript build, Vitest, Python reference tests and Wrangler dry-run. Cloudflare production deployment and a live FX fetch from the Worker remain separate and unverified.


### Code and documentation reconciliation — 1 December 2026
- [x] Re-read the current Yahoo fetch/cache layer, FX adapter, pure conversion helper, portfolio report integration, calculation contracts and existing tests on `main`.
- [x] Correct the report's native-currency disclaimer so it no longer contradicts the display-only combined MYR section.
- [x] Make FX freshness use the Yahoo quote's exchange timezone, matching the timezone used to derive the candle date; reject invalid timezones.
- [x] Isolate non-default Yahoo cache TTLs in separate cache keys so a 15-minute cache entry cannot be mistaken for the one-hour FX cache.
- [x] Add tests for timezone-boundary freshness, invalid timezone and the dedicated 3,600-second cache key.
- [x] Reconcile README and older plan sections, including Phase 7.1 Cron and Phase 8 FX checklist states, with the implemented code.
- [x] Final code validation of the review corrections (run `46484092544`, commit `c4bc4323ca64fc6ff26dacbc3961d84d6473d2f0`).
- [ ] Latest-main documentation follow-up CI (run `46484502117`, head commit `57373f7a326e59d7c93fa1220eed737cf01fd754`).
- [ ] Independently verify Cloudflare production deployment, live FX retrieval and first scheduled Cron event.

**Review findings addressed:** the earlier report intro claimed that no FX conversion occurred, despite the later display-only section. The README also said the report did not combine USD and MYR. The original Phase 7.1 and Phase 8 checklists remained unchecked despite later implementation records. These contradictions are now corrected. The review also found that FX freshness was compared against UTC even though the candle date was formatted in Yahoo's exchange timezone; the comparison now uses that same timezone. Finally, the Yahoo cache key now includes non-default TTL values, keeping the one-hour FX entry distinct from the ordinary 15-minute market-data key.

**Scope boundary:** this remains a display-only indicative conversion. The existing calculation engine, position weights, concentration and stop-risk remain native-currency. No production D1 data or migration was changed. Production deployment remains unverified.


## Portfolio workspace UI workstream

- Mobile-first requirements are mandatory and documented in docs/UI_IMPROVEMENT_PLAN.md. The phone layout is the primary design baseline, including bottom navigation, 44px touch targets, safe-area handling, stacked holding cards, full-screen detail, touch-readable charts and iOS-friendly forms.
- UI-0 data/API/security audit completed. UI-1 exposes GET /api/dashboard from the shared deterministic report pipeline and renders Overview, Holdings, Analysis and Assistant sections. UI-2 adds GET /api/positions/:ticker/chart and a touch-friendly daily close chart with average cost, technical/effective stop, trailing stop, gain-lock and TP1/TP2 overlays plus dated history. UI-3 adds create-position, metadata-only edit, transaction-based buy/sell, MMF NAV and paginated Activity. Cash editing, import/export and deletion of unused zero-quantity drafts remain open. Server-side idempotency/audit are implemented in source; production migration/deployment and live retry verification remain open.
- Dashboard reads require Cloudflare Access JWT authentication and return Cache-Control: no-store. The dashboard route intentionally does not require an Origin header for GET; future mutation routes must retain same-origin validation.
- No D1 schema migration, live portfolio mutation, production import or deployment verification is included in UI-1.
- UI-1 validation passed on commit `0a58fb67655f79b5057080749183646db6a617a7` (GitHub Actions run `46489555516`): npm audit, TypeScript build, public JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run. Cloudflare production deployment and iPhone visual QA remain unverified.
- UI-2 position chart validation passed on commit `e8168c18d574b5114af1932d4d9e34d7419f32a6` (GitHub Actions run `46490344437`): npm audit, TypeScript build, public JavaScript syntax check, Vitest (including position-chart API tests), Python reference tests and Wrangler deploy dry-run. Manual iPhone chart QA and production deployment remain unverified.
- UI-3 portfolio management API/form validation passed on commit `77810aec0614df9af1b0fbdb587211f3d0a75473` (GitHub Actions run `46491883951`): npm audit, TypeScript build, public JavaScript syntax check, Vitest (including Access/origin checks, Bursa symbol normalisation, activity pagination and transaction currency tests), Python reference tests and Wrangler deploy dry-run. Migration 0005 has not been applied to production; live deployment and iPhone form QA remain unverified.
- Final structured-report display-name follow-up passed on commit `7e261a38f508cc387a5215b5932d62654eedffb4` (GitHub Actions run `46492414530`): npm audit, TypeScript build, public JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run.
- UI-4 analysis and data-quality centre are implemented in source. Continue with manual iPhone visual review, verify production migration/deployment separately, then proceed to UI-5 only after the UI-4 release gates are reviewed. Update both this plan and docs/UI_IMPROVEMENT_PLAN.md after each completed phase.


### UI-3 ledger note

- Migration `0005_transaction_currency.sql` adds a nullable currency column to transactions. New buy/sell commands store the holding's native currency; legacy rows remain NULL rather than inferring from current holdings. The migration is committed but has not been applied to production.
- UI-5 now adds the cash-movement ledger before exposing cash changes. Hard delete for positions with transaction history remains prohibited; full sell continues to close the active holding while retaining the ledger.


### UI-3 mutation safety implementation

- Added migration `0006_portfolio_mutation_audit.sql` for audit records keyed by Cloudflare Access actor and client idempotency key. It records operation, ticker, request hash/details, processing/completed state, response status/body and timestamps.
- Create-position, buy/sell, metadata-edit and MMF NAV endpoints require an `Idempotency-Key` header. The server claims the unique actor/key pair with `INSERT OR IGNORE` before invoking the existing domain command. Identical completed retries replay the stored response; reusing a key with different request data returns HTTP 409; an in-flight request returns HTTP 409.
- The mobile review/confirm flow generates one UUID at confirmation and reuses it after a network error. Returning to edit/review generates a new key.
- Audit storage failure fails closed before the portfolio action. If execution is interrupted after the claim, the record remains `processing` and the same key cannot execute a second time. This favours duplicate prevention over automatic replay; reconciliation is required for an interrupted record.
- Failed validation/domain responses are stored and replayed for the same key. Only the Access subject is stored as actor; no Access token or secret is stored.
- CI validation is pending. Cloudflare production migration/deployment and live retry behaviour are not verified.


### Frontend navigation selector hotfix

- Fixed the app-shell navigation crash reported on the deployed site: `$("[data-view]")` returned one Element, so calling `.forEach()` threw before the UI could initialise. Navigation now uses the existing `$$()` helper, which wraps `document.querySelectorAll()` as an array.
- Applied the same correction to chart range-selector updates and the position-detail navigation active-state update. Audited `public/app.js` for other single-element `$()` calls followed by `.forEach()`; none remain.
- Cloudflare production deployment and live browser verification remain pending.

- Validation completed successfully in GitHub Actions run [#46542645283](https://github.com/fizminho/chatbot/actions/runs/46542645283) for commit `f96329b688b54f59b9832b5ff7a3e9cb1246c85d`: npm audit, TypeScript build, JavaScript syntax check, Vitest, Python unit tests and Wrangler deploy dry-run all passed.
- This validates the source and deployment bundle, but does not prove that Cloudflare has published the new build. Production deployment and live browser verification remain pending.


### UI-4 analysis and data quality — 1 December 2026
- [x] Reconcile the existing paginated Activity API and dated position monitoring history with the UI roadmap.
- [x] Confirm the Analysis view uses native-currency risk and concentration results from the deterministic report.
- [x] Add a Data Quality Centre showing unpriced holdings, stale/undated market data, missing stop levels, manual fallback observations and incomplete realised-P/L history.
- [x] Show per-position source, observation date and freshness without inventing historical data or inferring legacy transaction currency.
- [x] Add a versioned app.js URL so clients can retrieve the updated frontend after navigation/UI changes.
- [x] Update docs/UI_IMPROVEMENT_PLAN.md and this plan.
- [ ] Validate latest-main GitHub Actions after the final documentation commit.
- [ ] Verify Cloudflare production deployment and apply/verify committed D1 migrations only through the established Wrangler deployment workflow.
- [ ] Complete manual iPhone Safari review at 320–430px, including navigation, chart, bottom sheets, keyboard and scrolling.

**Scope:** no D1 schema changes, holdings/trade/NAV/cash mutations, import, or production portfolio data changes were made in UI-4. Data-quality flags are read-only diagnostics from ComputedReport; accounting and bracket calculations remain server-side.


### UI-5 cash ledger and portfolio value history — 1 December 2026

- [x] Add migration 0007 to create cash_movements and portfolio_value_history.
- [x] Carry forward the existing non-zero settings.cash_usd and settings.cash_myr balances as opening-balance rows. Do not replay historic trades because the opening balance already represents cash at activation time.
- [x] Record new buy cash settlement as -(quantity × price + fee) and sell settlement as quantity × price − fee. Holding changes, transaction rows and cash movement rows are submitted in one D1 batch.
- [x] Add cash movement types for deposits, withdrawals, dividends, interest, fees, balance adjustments, opening balances and trade settlement. API/UI supports deposit, withdrawal, dividend, interest, fee and signed adjustment.
- [x] Add Access-authenticated GET/POST cash movement APIs. Mutations require same-origin validation, server-side idempotency and audit. The legacy /cash command now records a balance adjustment instead of overwriting a setting.
- [x] Derive report and /holdings cash balances from SUM(cash_movements.amount), separately for USD and MYR.
- [x] Extend weekday Cron to save one portfolio value snapshot per currency and Malaysia-local date after the deterministic report. Incomplete totals remain null; any manual fallback price/NAV is labelled manual_data.
- [x] Add history API and Performance screen showing daily value, net external flows and absolute value change excluding flows since the first complete baseline.
- [x] Document formula and limits: adjusted change = latest total value − first complete baseline total value − net external flows after baseline. This is not TWR, IRR, CAGR or a percentage return. Dividends, interest, fees and trade settlement are treated as portfolio performance/expenses, not external contributions.
- [x] Add TypeScript and Python reference tests for cash-flow-adjusted history and API/trade settlement tests. Require a complete snapshot to establish the baseline; manual-data snapshots after that baseline remain labelled.
- [ ] Validate latest-main GitHub Actions, Wrangler dry-run and migration 0007 through the established Cloudflare Wrangler deployment workflow.
- [ ] Verify Cloudflare production deployment and first live scheduled portfolio snapshot.
- [ ] Complete manual iPhone Safari review of six-tab navigation, cash movement bottom sheet, Performance chart and small-screen scrolling.

**Scope:** implementation has not applied migration 0007 to production and has not modified live cash balances, holdings, trades or NAV. No pre-activation portfolio history is reconstructed. Negative cash is permitted and flagged rather than blocked because the app cannot determine broker buying-power or financing rules.


### UI-6 backup and safe position import — 1 December 2026

- [x] Add authenticated, no-store JSON backup export for holdings, transactions, cash movements, supported settings, monitoring history, trailing state and portfolio value history.
- [x] Exclude chat history, credentials, API keys and mutation audit/idempotency records from the export.
- [x] Add CSV template and mobile-first import preview in Activity.
- [x] Validate up to 50 new instrument rows, including required fields, duplicate tickers, existing ticker conflicts and Yahoo symbol normalisation.
- [x] Restrict import to additive zero-quantity position drafts. Existing holdings, quantities, average costs, cash and transaction history cannot be overwritten.
- [x] Require explicit confirmation, same-origin Access authentication, server-side idempotency/audit and D1 batch writes.
- [x] Add API tests for preview, duplicate rejection, confirmation and backup shape.
- [x] Update docs/UI_IMPROVEMENT_PLAN.md and this plan.
- [x] Validate latest-main GitHub Actions run [#46552176106](https://github.com/fizminho/chatbot/actions/runs/46552176106): npm audit, TypeScript build, JavaScript syntax check, Vitest, Python tests and Wrangler deploy dry-run.
- [ ] Verify Cloudflare production deployment separately.
- [ ] Complete manual iPhone Safari QA for CSV file selection, preview scrolling, confirm state and backup download.
- [ ] Design full backup restore only after a safe atomic strategy can preserve transaction IDs, cash ledger integrity, portfolio history and trailing state without partial writes or silent conflicts.

**Scope:** UI-6 adds no D1 migration and does not modify production portfolio data. CSV import creates zero-quantity drafts only. Full restore, position deletion and replace-all behaviour are intentionally not implemented.


### UI-7 complete portfolio backup restoration — 1 December 2026

- [x] Add JSON restore preview for Sembang backup format v1.
- [x] Validate all seven record collections, unique tickers/IDs, allowed settings, numeric constraints and ticker references.
- [x] Show current and incoming record counts before any mutation.
- [x] Require exact `RESTORE PORTFOLIO` confirmation.
- [x] Preserve ledger/history IDs and restore holdings, transactions, cash ledger, settings, monitoring, trailing state and portfolio value history.
- [x] Execute replacement deletes and chunked inserts in one D1 batch to preserve atomicity.
- [x] Retain chat messages and portfolio mutation audit/idempotency rows.
- [x] Use Access authentication, same-origin validation, audit logging and stable idempotency keys.
- [x] Keep export and restore limits aligned: 5 MB and up to 750 rows per collection.
- [x] Update docs/UI_IMPROVEMENT_PLAN.md and this plan.
- [x] Validate GitHub Actions run [#46553628365](https://github.com/fizminho/chatbot/actions/runs/46553628365) for commit `7efdd3d876742c427ecd4029c18e3262dd3ebac3`: npm audit, TypeScript build, JavaScript syntax, Vitest, Python tests and Wrangler deploy dry-run.
- [ ] Verify Cloudflare production deployment separately.
- [ ] Complete manual iPhone Safari QA, including backup export, file selection, preview, exact confirmation and post-restore refresh.
- [ ] Perform a controlled restore rehearsal only after a fresh backup is downloaded and safely stored.

**Scope:** UI-7 adds no D1 migration and has not changed production portfolio data. Restore is an explicit destructive replacement of portfolio financial records, not chat history or audit records.


## UI-8 — production and mobile acceptance readiness

### Delivered in source

- Added Access-authenticated, read-only `GET /api/diagnostics`. It checks the presence of the nine required portfolio/application tables and critical columns for holdings, transactions, settings, chat, monitoring, trailing state, mutation audit, cash ledger and portfolio value history.
- The diagnostics response returns only schema readiness, missing table/column names, check time and Worker version. It does not return holdings, balances, transaction records, chat content, credentials or secrets.
- Added `APP_VERSION = "ui8-readiness-20261201"` to the Worker vars so the public `GET /health` endpoint can identify this release once deployed.
- Added automated tests for both a complete schema and a deliberately missing transaction-currency column. The check is read-only and does not execute portfolio mutations or database writes.
- Cloudflare D1 supports `PRAGMA table_info(table_name)` through Worker bindings; this is used to verify columns rather than merely checking table names.

### Release verification still required

- GitHub Actions validation passed in run [#46554473482](https://github.com/fizminho/chatbot/actions/runs/46554473482) for code commit `9d4a99771976a78c7cc952bb29b96a78704dd024`: npm audit, TypeScript build, JavaScript syntax, Vitest (128 tests), Python reference tests and Wrangler deploy dry-run. An initial test-only matcher failure was corrected before this successful run.
- [x] Confirm Cloudflare Workers Builds deployed UI-8: `/health` returned `ui8-readiness-20261201` on 1 December 2026.
- [x] Open `/health` on the deployed app and confirm the version is `ui8-readiness-20261201`.
- [x] Sign in through Cloudflare Access and open `/api/diagnostics`: `status: ready`; all nine required tables and critical columns ready (checked 1 December 2026).
- Confirm migrations 0005–0007 are represented by the production schema. Do not run remote migrations from this chat; the deployment workflow owns migration application.
- Verify a fresh JSON backup can be exported and stored privately. Do not test restore on the live portfolio.
- [ ] Complete manual iPhone Safari checks for navigation, Overview, Holdings, chart overlays, Activity, cash movement forms, Performance, import preview and backup/restore preview. Initial Assistant report review exposed a Markdown rendering defect; see UI-9. A real restore remains excluded from QA unless an isolated database is available.
- Confirm the first post-release weekday Cron snapshot appears naturally. Do not fabricate or backfill historical portfolio values.
- No production restore, import, trade, cash movement or portfolio data change is authorised by UI-8.



## UI-9: assistant reply rendering and copy action

- [x] Fix the over-escaped inline-Markdown regular expression in `public/app.js`. The previous matcher could match ordinary text and strip its first and last characters; this caused the missing leading letters visible in the user's 1 December iPhone screenshot.
- [x] Add a per-assistant-reply **Copy all** action. It copies the original complete reply, including tables and Markdown source, using the Clipboard API with a selection-based fallback for older browser support.
- [x] Show brief copied/error feedback and keep the action available for replies loaded from chat history.
- [x] Add mobile sizing rules for the reply body and copy action; bump static asset version to `20261201-ui9`.
- [x] Update both plan documents.
- [x] GitHub Actions run [#46557505606](https://github.com/fizminho/chatbot/actions/runs/46557505606) passed for commit `2857d8d02e78cdc859499c2d7bd2b8298317019c`: npm audit, TypeScript build, JavaScript syntax check, Vitest, Python reference tests and Wrangler deploy dry-run.
- [ ] Verify Cloudflare deployment of UI-9 and manually confirm report text retains its first/last characters and Copy all works in iPhone Safari.

**QA finding:** UI-8 Worker deployment and production D1 diagnostics are confirmed ready. The first mobile report inspection found a frontend Markdown parsing bug. No portfolio data or database schema was changed by UI-9.

## UI-10 — opportunity analysis, buy/hold decision support and cash-aware sizing

### Product goal

Extend the existing portfolio workspace with a first-class potential-stock workflow. The user can test a ticker at its latest available daily close without first creating a holding, inspect reference entry/stop/target levels, and simulate the effect of a proposed purchase against existing holdings and native-currency cash.

### UX and workflow

- Add an **Opportunities** view reachable from Analysis and mobile navigation without removing existing destinations. Keep mobile controls touch-friendly and the candidate form short.
- Candidate input: ticker, asset type (equity/ETF), market currency (USD/MYR), Yahoo Finance symbol (allow Bursa .KL mapping), volatility class, and either planned quantity or planned spend. Show which input is being used and estimated quantity/spend; do not assume broker lot sizes or fractional-share rules.
- Candidate analysis uses the latest available Yahoo daily close and existing daily candle pipeline. Clearly label observation date, exchange timezone, freshness and 15-minute cache behaviour. Never describe a daily close as a live/intraday price.
- Generate a candidate bracket with the existing deterministic calculateBracket engine, using the candidate reference price as hypothetical entry/cost reference. Show entry reference, stop loss, TP1, TP2, risk per share/unit, reward/risk, potential loss/gain for planned size, and underlying ATR/support/resistance inputs. If lookback or freshness is insufficient, withhold levels and state why.
- Distinguish **setup quality** (technical/bracket evidence) and **portfolio fit** (cash availability, native-currency exposure, concentration and incremental stop-risk). Avoid collapsing these into a simplistic prediction or guaranteed buy/sell instruction.
- Present a plain-language outcome such as Potential setup, Wait for better entry, Avoid adding risk, Hold / manage existing position, or Insufficient data, with explicit rule-based reasons and flags. Existing positions use the current management advisor; a candidate simulation must not overwrite or replace its existing holding advice.
- For an existing ticker, show current position and proposed additional purchase side by side: current average cost/management status, proposed blended cost basis (only when quantity and cash data are complete), post-purchase market value/weight, and incremental stop-risk. Do not write any portfolio data.
- Use the existing cash ledger as the sole cash source. Show available USD and MYR separately, estimated trade cash requirement including optional fee, and projected remaining cash in the matching currency. Never use indicative combined-MYR FX for buying power or merge native-currency cash.
- If planned spend is entered, compute estimated quantity as spend divided by latest daily close after reserving the entered fee; explicitly label this as a mathematical estimate, not broker-accepted quantity. If planned quantity is entered, compute required cash including fee.
- Add a compact cash summary to the Opportunities view and ensure existing Overview/Activity cash balances remain consistent. Do not create a second cash field or ledger.

### Deterministic decision rules and safety

- Reuse getYahooDailyData, calculateIndicators, calculateBracket, advisePosition, and calculatePortfolioRisk where current contracts fit. Use Python reference functions/tests for the new scenario and portfolio-fit rules where practical; Worker production remains TypeScript.
- Setup quality considers data completeness/freshness, bracket availability, reward/risk, technical rule-count signal and RSI. Negative signal/overbought RSI are cautions, not standalone trade commands.
- Portfolio fit considers native-currency cash after estimated cost, post-trade single-position weight against the existing 25% review threshold, and whether incremental downside can be quantified. Missing price/stop/cash inputs must produce Insufficient data or an explicit incomplete flag, never a guessed result.
- Keep USD and MYR scenarios separate. No FX conversion for cash sufficiency, position sizing, portfolio weights or stop-risk.
- Candidate analysis is read-only: no auto-add holding, no trade, no cash movement, no order placement and no trailing-state mutation. The user must separately use existing Buy flow if they choose to transact.
- Use Access-authenticated API behaviour, same-origin validation for POST, strict ticker/symbol/input validation, request-size bounds, no-store responses, and no logging of sensitive portfolio payloads.
- No Gemini dependency required for the core verdict. Any future narrative layer must remain secondary to deterministic figures and must not invent levels.

### Planned implementation and validation

- [x] Add pure opportunity bracket/position-sizing/portfolio-fit calculations and Python reference tests.
- [x] Add an Access-authenticated, same-origin POST analysis API using Yahoo daily candles, existing holdings and cash ledger. API is read-only; it does not call the report command or update monitoring/trailing state.
- [x] Add mobile-first Opportunities UI with candidate form, TP/SL level guide, setup assessment, portfolio-fit assessment, cash impact and Add cash shortcut.
- [x] Add TypeScript/Python calculation tests and API tests for planned spend/quantity, fees, stale/incomplete technical data, insufficient cash, concentration and read-only behaviour.
- [x] No D1 schema migration is needed. API test verifies no D1 write method is called during analysis.
- [x] Update both plan documents after implementation and validation.
- [ ] Complete iPhone Safari QA and verify Cloudflare deployment separately from GitHub Actions/Wrangler dry-run.

**Scope clarification:** Cash balances and cash movements already exist in the ledger and Activity UI. UI-10 surfaces those balances in the opportunity workflow and uses them in purchase simulations; it does not create a second cash balance or duplicate cash CRUD.


### UI-10 implementation status (1 December 2026)

- Implemented `src/calc/opportunity.ts` for planned-quantity or planned-budget sizing, fee inclusion, cash-after-purchase, potential stop/TP outcomes, projected blended average cost, post-purchase position weight and deterministic setup/portfolio-fit verdicts.
- Added Python reference implementation and unit tests under `python/opportunity_reference.py` and `python/test_opportunity_reference.py`.
- Added `POST /api/opportunities/analyse`. It authenticates through Cloudflare Access, checks same-origin, validates ticker/symbol/currency/type/volatility and sizing input, fetches Yahoo daily candles, assesses exchange-timezone freshness, reads native-currency cash and current holdings, and returns a no-store response. It does not call the mutating report pipeline or write to D1.
- Existing same-ticker positions are compared with the proposed addition. Current position management includes the stored trailing stop; a breached effective stop changes the verdict to avoid adding risk, while a currently managed position can yield hold/manage existing rather than a fresh-buy verdict.
- Portfolio fit is withheld when current same-currency holding valuation is incomplete or stale. More than 12 same-currency holdings also causes an incomplete valuation rather than an optimistic partial concentration estimate.
- Added the mobile-first Opportunities screen with quantity/budget mode, ticker/Yahoo symbol, asset type, currency, volatility class and fee. It shows hypothetical entry at the latest daily close, stop/TP1/TP2, R/R, RSI/ATR/signal, projected cash, potential loss/gains and position weight.
- Existing cash ledger remains authoritative. USD and MYR cash are shown separately. The Opportunities screen includes a shortcut to the existing Add cash movement form; no second cash balance or ledger was created.
- Static asset cache version bumped to `20261201-ui10`; Worker `APP_VERSION` bumped to `ui10-opportunities-20261201` so the deployed build can be verified at `/health`.
- GitHub Actions run [#46560688272](https://github.com/fizminho/chatbot/actions/runs/46560688272) passed for code commit `6236878b6ffdf26b1648b99a7534cc7d07acb3ba`: npm audit, TypeScript build, JavaScript syntax, Vitest, Python reference tests and Wrangler deploy dry-run.
- No production holdings, trades, cash movements or D1 rows were changed. No migration was added.
- Cloudflare deployment of UI-10 and manual iPhone Safari acceptance remain unverified. Wrangler dry-run and GitHub Actions success do not prove production deployment.


## UI-11 full portfolio dashboard release status — 1 December 2026

The UI-11A through UI-11E implementation slices are committed on main. UI-11F code and automated acceptance are complete for the current repository state.

- Latest accepted commit: b656508a2f59831bfb57af277546d7fab7e66e06.
- GitHub Actions [run #508](https://github.com/fizminho/chatbot/actions/runs/46591385708) passed npm audit, TypeScript build, JavaScript syntax validation, 143 Vitest tests, Python reference tests and Wrangler deploy dry-run.
- UI-11F fixed the six-destination mobile navigation grid, added regression coverage for the mobile shell and unauthenticated dashboard reads, and configured Worker APP_VERSION as ui11-full-portfolio-20261201.
- The UI-11 implementation preserves native USD/MYR accounting, existing cash ledger authority, server-side calculations and no-trade/no-broker boundaries. No migration or production portfolio mutation was performed.
- Cloudflare Workers Builds production deployment, deployed /health version, authenticated read-only diagnostics/report reconciliation, and physical iPhone Safari plus desktop acceptance have not yet been independently verified. Do not describe the release as production-accepted until those checks are recorded in docs/UI11_FULL_PORTFOLIO_MANAGEMENT_PLAN.md.

## IPO / limited-trading-history analysis — implementation

**Status: implemented in PR #7; CI validation pending.** This is an additive analysis layer. The standard 20-bar+ indicator and bracket path remains unchanged.

### Adaptive lookbacks

| Valid daily bars | Mode / maturity | ATR | RSI | Swing range | Confidence |
|---:|---|---:|---:|---:|---|
| 1–4 | IPO discovery | withheld | withheld | listing-day range only | Very low |
| 5–9 | IPO discovery | 5 | 5 (from 6 closes) | 5 bars | Very low |
| 10–14 | Early technical | 7 | 7 | 10 bars | Low |
| 15–19 | Early technical | 10 | 14 | 15 bars | Moderate |
| 20–59 | Developing | 14 | 14 | 20 bars | Standard |
| 60+ | Mature | 14 | 14 | 20 bars | Standard |

Short lookbacks are labelled with their actual periods. The standard ATR(14), RSI(14), Bollinger and 20-bar swing values remain null when their true lookback is unavailable; adaptive values are separate fields and are never mislabelled as standard indicators.

### IPO-specific references

- First available session high/low is shown as the listing-day range. It is not represented as the official IPO offer price.
- Anchored VWAP is calculated from the first available candle through the latest candle only when Yahoo supplies valid volume for every included session. Otherwise it is unavailable.
- For short-history brackets, observed resistance can cap TP1; if no resistance exists, TP1/TP2 use 1.5R/2.5R risk multiples and are labelled as calculated targets, not historical resistance.
- A complete provisional bracket requires at least five valid daily bars. Under five bars, stop and target levels remain withheld.
- Short-history setups cannot be labelled potential_setup for a new purchase. Existing-position accumulation advice waits for more history. This avoids turning a provisional bracket into an automatic buy signal.
- The analysis mode is inferred from available Yahoo bars. It does not prove the security is a new IPO; suspended, renamed or data-limited securities can also have short histories. The official IPO date and offer price are not currently supplied by Yahoo and are not invented.
- No order, holding, cash balance or production D1 record is changed by this feature.

### Validation

- Added Vitest coverage for 4-, 11- and 15-bar scenarios, adaptive periods, volume VWAP, provisional brackets and the buy-safety gate.
- GitHub Actions Validate workflow is being used for npm audit, TypeScript build, browser JavaScript syntax, Vitest, Python unit tests and Wrangler deploy dry-run. Production deployment and live iPhone QA remain separate checks.


## UI-12: confirmed versus provisional portfolio stop risk

- [x] Classify short-history / IPO-derived brackets as provisional using the existing `analysisMode`; standard-history positions remain in confirmed risk.
- [x] Preserve the combined native-currency stop scenario while separately reporting confirmed-only and provisional-only exposure.
- [x] Show confirmed and provisional loss scenarios in Analysis, including a clear note that provisional levels are not confirmed risk controls.
- [x] Keep USD and MYR isolated and retain incomplete-stop handling within each scenario.
- [x] Add unit tests for the risk calculator and report orchestration.
- [x] GitHub Actions Validate run [#544](https://github.com/fizminho/chatbot/actions/runs/46604113437) passed for commit `5aeebee5819ccc3f58bda553a9eba20c47211c39`: npm audit, TypeScript build, JavaScript syntax, Vitest, Python unit tests and Wrangler deploy dry-run.
- [ ] Verify production deployment and complete iPhone Safari QA separately.

**Interpretation:** These figures compare average cost with reference stop levels and are scenario estimates, not guaranteed losses or execution prices. The confirmed-only figure deliberately excludes limited-history positions; the provisional-only figure isolates them. The combined figure includes both and must not be presented as a reliable maximum-loss guarantee.


## UI-13: IPO recovery confirmation and holding action labels

- [x] Calculate the number of consecutive daily closes above anchored VWAP when complete daily volume is available.
- [x] Compare the latest five-session swing low with the preceding five-session swing low when at least ten candles exist.
- [x] Expose four transparent recovery checks: close above VWAP, three consecutive closes above VWAP, adaptive RSI at/above 50, and a higher recent swing low.
- [x] Classify limited-history recovery as weak, building, confirmed or unavailable. Even a confirmed result remains a wait state until chart maturity improves; it is not a buy signal.
- [x] Add explicit holding action labels (Hold, Wait, Add Candidate, Reduce Risk, Exit Review) and show the action plus recovery progress on holding cards.
- [x] Add indicator and management regression tests.
- [x] GitHub Actions Validate run [#548](https://github.com/fizminho/chatbot/actions/runs/46604854047) passed for commit `cd2d06065d1bd7ebcbc06e8634954cb3b412e6dc`: npm audit, TypeScript build, JavaScript syntax, Vitest, Python unit tests and Wrangler deploy dry-run.
- [ ] Verify production deployment and iPhone Safari layout separately.

**Guardrail:** Recovery checks are descriptive confirmation evidence. They do not override a breached stop, short-history buy gate, stale-data warning, cash sufficiency or concentration limits. Missing volume means VWAP recovery is unavailable, not assumed.


## UI-14: IPO maturity progress and target-method transparency

- [x] Add a mobile-first 0–20 valid daily-session progress bar to limited-history holding cards and the position detail view.
- [x] Explain that 20 sessions unlock the standard 20-session technical lookback; 60 sessions are required for the mature-history classification.
- [x] Correct TP1 classification: call it technical-resistance-capped only when observed resistance actually limits the configured reward/risk objective.
- [x] Identify TP2 independently as a 2.5R objective, optionally capped by an available 52-week high.
- [x] Expose TP1/TP2 methods and their reference levels through the position chart API.
- [x] Reuse the dashboard's adaptive bracket and management result in the position chart API rather than silently recalculating a standard-only bracket.
- [x] Add regression tests for target-method classification and chart API maturity/target metadata.
- [x] GitHub Actions Validate run [#553](https://github.com/fizminho/chatbot/actions/runs/46606203614) passed for commit `b76e1a25b880659aaa0f0d9a8b431f21422ab29a`: npm audit, TypeScript build, browser JavaScript syntax, Vitest, Python unit tests and Wrangler deploy dry-run.
- [ ] Verify deployed production behaviour and iPhone Safari layout separately.

**Interpretation:** The maturity bar counts valid daily candles returned by the market-data provider, not calendar days. TP1/TP2 are price scenarios derived from current close and stop distance. A resistance-capped target is not the same as a risk-multiple target; TP2 may be constrained by a 52-week high. These are analytical reference levels, not guaranteed fills or broker orders.

## Portfolio decision and stop-risk upgrade — 1 December 2026

Implemented on feature branch `feat/portfolio-decision-risk-upgrade`:

- USD whole-share equity defaults now use a one-share minimum TP1 partial only when at least two shares are held. This prevents a 3-share holding from producing a zero-share TP1 while retaining at least one share. Bursa 100-unit lot rounding remains unchanged; ETFs/fractional units remain unconfigured unless an explicit broker increment is supplied. The 18003765.FD non-sellable exclusion is unchanged.
- Stop-risk scenarios now include per-position gross downside, gain-at-stop offsets, and each holding's share of gross downside. The existing headline portfolio risk continues to net gains at stops against losses and remains native-currency. Confirmed/provisional separation is preserved.
- The report now explains gross versus net stop risk and explicitly says fees/slippage are excluded because no fee/slippage assumption is configured. No guessed brokerage fee or slippage default is introduced.
- The opportunity-analysis API now returns read-only HOLD, BUY_MORE (only if proposed sizing fits cash), REDUCE_25 and WAIT scenarios for existing holdings. It shows projected quantity, average cost, market value, currency-portfolio weight, cash after the scenario and stop-distance exposure. REDUCE_25 is a mathematical comparison before fees and lot-size checks, not a trade instruction. Existing stop levels are never widened and no holdings/orders are changed.
- Added regression tests for minimum-one-share TP1 sizing, per-position risk attribution, and scenario calculations.

Validation status: PR #17 merged to main as `0d2ec5ff2d5832701dc6209f236607e035e9443a`. Post-merge CI run `46644195101` and Validate run `46644195134` both passed, including TypeScript build, all Vitest tests, Python unit tests, npm audit and Wrangler deployment dry-run. No production D1 data, holdings, cash, brackets or stop state were changed by this work. Cloudflare production deployment and live API behaviour remain unverified.


## AI decision response: deterministic position scenario context

- [x] Attach read-only HOLD, REDUCE_25 and WAIT comparisons for each priced, sellable equity/ETF holding to the Gemini decision context.
- [x] Keep scenario values in each holding's native currency sleeve; use report-calculated current quantity, average cost, close, stop, cash and portfolio value only.
- [x] Do not invent a BUY_MORE budget or quantity. Mark it not assessed until the user supplies a purchase size; the existing sized opportunity API remains the only path that can produce a cash-checked BUY_MORE comparison.
- [x] Exclude non-sellable/MMF holdings from equity-style trim/add scenarios, including 18003765.FD. Withhold scenario values when a valid market price is missing.
- [x] Add deterministic scenario-context and Gemini-payload regression tests.
- [x] GitHub Actions Validate run [#638](https://github.com/fizminho/chatbot/actions/runs/46645632865) and CI run [#187](https://github.com/fizminho/chatbot/actions/runs/46645632952) passed: npm audit, TypeScript build, JavaScript syntax, Vitest, Python reference tests and Wrangler deployment dry-run.
- [x] PR [#18](https://github.com/fizminho/chatbot/pull/18) merged to `main` as `0c015ec64fe9e92d444f09111726a22f9997c59a`.
- [ ] Verify Cloudflare production deployment and live AI response separately; no holdings, cash, stop, trade or order data is changed by this feature.

**Interpretation:** REDUCE_25 is a mathematical 25% trim at the latest daily close before fees and broker lot-size checks, not a sell instruction. HOLD and WAIT preserve current quantity and stop. BUY_MORE is withheld in general portfolio chat because no purchase size was supplied; it must not be inferred from cash balance alone.


## Position scenario reconciliation and Gemini response diagnostics

- [x] Align scenario gross loss/gain/net P&L at stop with the report's cost-basis stop-risk calculation; keep current-price-to-stop exposure as a separately named distance measure.
- [x] Use only a known exit-plan quantity increment for report-level REDUCE_25. Round the trim down to a valid increment; suppress it when the increment is unknown or the rounded trim is zero (for example, 3 whole NVDA shares).
- [x] Keep scenario weights explicitly based on the native-currency sleeve including cash. USD and MYR remain separate.
- [x] Explain WAIT as the same unchanged position/cash exposure as HOLD, but with action deferred pending evidence.
- [x] Increase Gemini response budget and capture safe shape-only diagnostics for HTTP 200 but incomplete/empty responses. Do not log raw prompts, generated text or provider response bodies.
- [x] Add tests for report-risk reconciliation, lot increments, unknown ETF increments, Gemini incomplete interactions and documented output_text responses.
- [x] CI run [#192](https://github.com/fizminho/chatbot/actions/runs/46647565242) and Validate run [#643](https://github.com/fizminho/chatbot/actions/runs/46647565286) passed: TypeScript build, npm audit, Vitest, Python reference tests, JavaScript syntax and Wrangler dry-run.
- [x] PR [#19](https://github.com/fizminho/chatbot/pull/19) squash-merged to main as `db7369703d63ce40315101f5c3ace591fba7e000`.
- [ ] Verify live /report and AI analysis after Cloudflare deploy. No holding, cash, bracket, trade or order is changed by this feature.

**Risk definitions:** grossLossAtStop, gainAtStop and netPnlAtStop are cost-basis-to-stop figures and must reconcile with /report. priceToStopExposure is current close minus stop multiplied by quantity, floored at zero; it is a price-distance exposure, not the portfolio's cost-basis loss.


## Report stop-integrity and exit-quantity clarity

- [x] Suppress IPO-discovery stop values when fewer than five valid bars exist, including an unproven persisted trailing value; keep the holding and quantity visible but mark stop proceeds and risk coverage unavailable.
- [x] Expose current-price-to-stop exposure separately from cost-basis loss/gain/net P/L at stop.
- [x] Show configured TP1 target percentage and actual rounded sell percentage.
- [x] Clarify TP2-first versus TP1-first sequencing and that SL quantity follows the current recorded holding after an actual partial sale is recorded.
- [x] Add regression tests for one-bar IPO stop withholding, incomplete risk coverage, actual TP1 percentage and distinct stop-exposure metrics.
- [ ] Run GitHub CI and Validate workflows; verify production behaviour separately after deployment.

**Safety note:** A trailing-stop value without independently recorded provenance cannot override an IPO-discovery bracket that has fewer than five valid daily bars. This prevents an old or provisional value from being presented as a validated stop. No holdings, cash, trades, orders or trailing-state records are changed by report generation.


### IPO trailing-stop display follow-up

- [x] Prevent the report orchestration layer from reapplying a persisted trailing stop while fewer than five valid IPO-discovery candles exist.
- [x] Clear only the unproven trailing-stop value while retaining high-watermark history, so it cannot silently reactivate after more candles arrive.
- [x] Withhold the same value in the high-watermark report table and position-chart API.


## Trailing-stop provenance and confidence labels

- [x] Track the previous persisted stop separately from the current technical bracket and chandelier candidate during report calculation.
- [x] Label the effective stop source as technical bracket, chandelier, previously ratcheted stop, or a combination when multiple components tie.
- [x] Prefix non-standard / limited-history stop sources as provisional and show available daily-bar count plus confidence.
- [x] Expand the high-watermark report table to show technical stop, chandelier candidate, previous stop, effective stop, and source side by side.
- [x] Add unit and report tests for provisional IPO, previously ratcheted, combined, and unavailable stop provenance.
- [ ] Run CI and Validate workflows; verify production report output separately.

**Guardrail:** The provenance display is descriptive only. It does not change the five-bar IPO bracket eligibility threshold, stop calculation, high-watermark ratchet, risk sizing, holdings, or orders.


## Stop protection review and gain-lock clarity

- [x] Calculate the distance from the latest price to the gain-lock reference and effective stop, in native currency and as a percentage of current price.
- [x] Calculate the positive per-share gap between the gain-lock reference and effective stop, plus the current-quantity display total.
- [x] Distinguish an unavailable effective stop, no available gain-lock reference, a stop below the reference, and a stop at/above the reference.
- [x] Explicitly state that the gain-lock reference is advisory only: it is not persisted, does not participate in the trailing-stop ratchet, and does not place or modify broker orders.
- [x] Keep the existing technical bracket, trailing-stop ratchet, position sizing, holdings, cash, and risk calculations unchanged.
- [x] Add unit tests for gap/distance calculations and report integration.

**Interpretation guardrail:** The floor-to-stop gap is only the distance between two analytical levels multiplied by current quantity. It is not a forecast loss, guaranteed exit price, or amount that can be recovered. The effective stop remains governed by the existing technical/chandelier/previous-stop logic.

**Report wording clarification:** Label the 50% value as an *indicative gain-lock reference* and the per-share amount as *indicative gain above cost*. The report must not imply that this amount is realised, guaranteed or protected by the effective stop. The reference remains advisory and recalculates from the latest close; calculations and stop behaviour are unchanged.


## Material company-news and technical-thesis analysis

- [x] Classify RSS headlines as company-specific, sector/macro, general commentary or unclear; add keyword-based materiality and thesis-relevance triage.
- [x] Explicitly mark RSS discoveries as not primary-source verified and require issuer/exchange/regulator confirmation before describing material events as confirmed.
- [x] Update Gemini instructions to connect reported events to existing technical signals, RSI/ATR availability, market freshness, stop, TP1/TP2 reward-risk, trailing stop and position status without inventing financial impact or changing deterministic levels.
- [x] Keep all event labels advisory, preserve hard risk gates, no-auto-buy, no-order and read-only behaviour.
- [ ] Run CI and Validate; verify deployed AI output separately.


## Automatic exit-trigger assessment

- [x] Add deterministic trigger evaluation to the existing exit plan: effective stop first (sell all current remaining shares), TP2 (sell all then-current shares, including TP2-first), TP1 (sell configured rounded partial quantity), otherwise hold.
- [x] Require a fresh dated Yahoo daily close and a sellable instrument before emitting a triggered quantity. Stale/unknown/manual-price observations and non-sellable holdings return unavailable rather than inventing an action.
- [x] Surface the trigger state, exact quantity, trigger level and reason in `/report`; keep all actions advisory and read-only. No broker order, holding quantity, cash or trade record is changed.
- [x] Add regression tests for TP1 partial, TP2-first full exit, stop full exit, TP1-filled hold, stale-price suppression and non-sellable suppression.
- [x] Preserve the ETF fractional-increment safety guardrail: SPUS has a fractional recorded quantity, so do not invent a broker lot increment or an automatic partial-exit quantity. Its bracket/target analysis remains available, but the exit quantity/trigger plan stays unavailable until a supported increment is known.
- [ ] Run CI/Validate and independently verify Cloudflare production deployment and live report output.

**Default remains unchanged:** TP1 30% (rounded down to the known lot increment, with existing USD minimum-one-share rule), TP2 full current remainder, SL full current remainder. This is automatic trigger assessment, not automatic trade execution.


## Anchored take-profit targets and limited-history risk review

- [x] Preserve the first valid TP1/TP2 ladder recorded after the latest purchase, using dated position-monitoring history; imported positions without a transaction ledger use their current holding update timestamp as the lifecycle boundary.
- [x] Keep target levels stable across price-only declines. A new purchase starts a new target-anchor cycle; partial sells do not reset the anchor.
- [x] Recalculate reward/risk against the current close and effective stop without moving the anchored target levels. Once a target has been crossed, its remaining reward/risk is reported as unavailable rather than positive.
- [x] Reuse the anchored report bracket in the position chart API through its existing report orchestration path.
- [x] Promote limited-history positions to explicit **Elevated short-history risk / Exit Review** when the technical signal is Negative or measured ATR is at least 10% of price; add a direct warning that limited history is not evidence of low volatility or low downside risk.
- [x] Add regression tests for target anchoring, crossed targets, invalid anchors, unavailable stop inputs, negative limited-history signals and very high ATR relative to price.
- [x] GitHub Actions CI run [#281](https://github.com/fizminho/chatbot/actions/runs/46915347717) passed: TypeScript build, Vitest suite and Wrangler deploy dry-run.
- [x] GitHub Actions Validate run [#732](https://github.com/fizminho/chatbot/actions/runs/46915347528) reached the npm audit gate but was blocked by the existing transitive `ws` high-severity advisory (`ws` 8.0.0–8.22.2 through Wrangler/Miniflare); build/test steps in that workflow were skipped. The separate CI run above passed build, tests and dry-run. Avoided `npm audit fix --force` because npm reports it would downgrade Wrangler to 3.107.3.
- [ ] Verify Cloudflare production deployment and live SKACAP/NVDA/SPUS output separately. No holding, cash, trade, order or existing trailing-stop state is changed by this implementation.

**Guardrails:** Target anchoring is automatic and has no manual override. The anchor is reset only by a new purchase cycle (or a new imported holding lifecycle when there is no transaction ledger); a sell does not reset the thesis. A falling close alone cannot lower TP1/TP2. Material fundamental/thesis invalidation is surfaced for review rather than guessed from price movement. Stop calculation and the existing monotonic trailing-stop ratchet remain separate from the target ladder.


## Automatic position-risk sizing

- [x] Add a deterministic, read-only sizing calculator using native-currency portfolio NAV and current-price-to-stop distance.
- [x] Apply an automatic 1% per-position risk reference, 5% aggregate portfolio stop-exposure cap, and 25% maximum position-weight reference; these are explicit model assumptions, not editable holding-level exit policies.
- [x] Reduce the per-position budget by confidence: standard 100%, moderate 75%, low 50%, very low 25%. Limited-history positions therefore receive a smaller risk allowance.
- [x] Limit additional quantity by the remaining per-position and portfolio risk budgets, the 25% concentration ceiling, available cash and known market lot increments (MYR 100, USD 1).
- [x] Withhold sizing for the entire currency sleeve if any non-MMF holding has stale/missing market data, no valid stop, IPO-discovery history, or incomplete NAV/cash. USD and MYR remain separate.
- [x] Expose maximum allowed quantity, suggested additional quantity, excess quantity and the assumptions in the deterministic report/API; never create orders or mutate holdings.
- [x] Add unit tests for cash/risk/concentration constraints, aggregate exposure, limited-history haircuts, incomplete inputs, currency separation and over-budget holdings.
- [ ] Run GitHub Actions CI, full Validate workflow and Wrangler dry-run on the updated PR.
- [ ] Verify production report output for SKACAP, MYDCD, NVDA and SPUS after merge/deployment.

**Guardrails:** This is an automatic sizing reference, not a trade instruction. It uses current-price-to-stop exposure, not cost-basis P/L, and cannot guarantee realised loss. The 1%/5%/25% limits are model defaults, not a personal risk assessment. No broker orders, quantities, cash, holdings, exit policy or trailing-stop state are changed.


## Analyst UI refresh — 3 December 2026

- [x] Introduce a consistent dark analyst visual system with restrained teal/blue accents, clearer typography, standardised surfaces, spacing and mobile navigation.
- [x] Improve the portfolio performance chart with a flow-adjusted change mode, value mode, clearer axis labels, shaded area, interactive point inspection and keyboard navigation.
- [x] Improve position chart readability with daily high/low range markers and a subtle price-area fill while retaining existing selectable TP/SL overlays and data.
- [x] Refresh static asset cache keys so mobile browsers request the updated UI.
- [ ] Validate with GitHub Actions and review the resulting build/test output. Production deployment and iPhone Safari visual QA remain separate verification steps.


## Deterministic evidence confidence framework — 3 December 2026

- [x] Add a pure evidence assessment for price-history maturity, volatility, trend, exit structure, risk/reward and market-data freshness.
- [x] Publish a 0–100 evidence-completeness score with High / Moderate / Low labels; explicitly state that this is not a probability of profit.
- [x] Require at least 60 valid daily bars, fresh dated data, complete technical and bracket inputs, valid risk/reward and a ready bracket before High confidence is possible.
- [x] Treat adverse trend and high volatility as real limiting evidence, not as missing data or reasons to hide risk.
- [x] Explain each limitation and the specific evidence needed to improve the assessment.
- [x] Surface the assessment in the deterministic portfolio report and structured report response.
- [x] Add regression tests for high-confidence gates, limited history, stale data, high volatility, invalid brackets and negative trend.
- [ ] Run GitHub CI and Validate workflows; review all results before merge.
- [ ] Verify the evidence panel in the deployed dashboard and mobile Safari separately.

**Guardrails:** The score measures evidence quality/completeness only. It is not a success probability, return forecast or recommendation to buy/hold/sell. New data can improve completeness but cannot override adverse signals. Confidence does not move stops/targets, resize positions or execute orders.


## Evidence confidence history — 3 December 2026

- [x] Persist each dated position evidence assessment alongside its existing daily monitoring snapshot, keyed by ticker and market date.
- [x] Display the latest five dated reviews in the position detail view with score and High / Moderate / Low label.
- [x] Keep confidence history informational only; it cannot change stops, targets, sizing or execution.
- [x] Include evidence fields in portfolio backup and restore, while accepting older schema-version-1 backups that predate these optional fields.
- [ ] Run CI and Validate, then verify the D1 migration and deployed position detail view separately.

**Guardrails:** Reviews are one-per-market-candle, not one-per-page-refresh. The score is evidence quality, never a probability of profit. Historical records before this migration remain unscored and are labelled as such rather than backfilled with fabricated assessments.


## AI commentary reliability and cost-control update

- Kept deterministic application calculations, risk gates, numeric evidence validation and the RM20 ILMU cumulative budget as hard safeguards.
- ILMU Claw Free models are now attempted only after a confirmed ILMU credit/quota response (HTTP 402, the explicit billing quota code, or a matching exhausted-credit/quota 429). A budget reservation failure, ordinary model-unavailable response, transport error or malformed HTTP 200 response does not fan out into free models.
- When an HTTP 200 response fails numeric evidence validation, the router stops instead of cycling through Claw models and then every Gemini candidate. The chat endpoint displays its deterministic report fallback. Actual token usage (or the conservative reservation when usage is unreadable) is still charged to the ILMU ledger, and failed paid requests remain included in the cumulative RM20 cap.
- The numeric validator accepts ordinary rounding of values already present in evidence and one narrowly defined derived quantity: the exact integer difference between the supplied deterministic HOLD and REDUCE_25 quantities. It does not whitelist arbitrary model-generated values; e.g. a 700-share trim is accepted only when the two scenario rows prove that difference, while an unsupported 48.28% remains rejected.
- AI instructions now request a compact explanation (maximum 250 words, five short headings), prohibit recreating numeric tables and prohibit AI arithmetic. Financial figures, bracket distances, reward/risk and scenario outcomes remain owned by deterministic code.
- General commentary and commentary-only headlines are excluded from directional news sentiment. Unrelated property/sports/labour headlines therefore cannot create a positive company-news signal. Company-specific and relevant sector/macro evidence remain eligible for cautious directional classification; headlines remain unverified until primary-source confirmation.
- Conversation context sent to ILMU is limited to the latest four messages, each capped at 1,200 characters.
- Regression coverage added for credit/quota-only Claw fallback, free-model validation stop, deterministic trim arithmetic, invalid-response router stop, compact prompt contract and unrelated-news sentiment.
- Validation: PR #64 merged to main at `4a4339242229c6c3c08ee2819b463a92e1918917`. GitHub Actions Validate run `47111719336` passed npm audit, TypeScript build, browser JavaScript syntax check, Vitest, Python unit tests and Wrangler deploy dry-run; CI run `47111719461` also passed TypeScript build, Vitest and Wrangler deploy dry-run. Production Cloudflare deployment is tracked separately and has not been independently verified here. No D1 migration, production data write or Worker secret change was included.


## Moomoo Malaysia fee engine (PR #66)

- Added `src/calc/fees.ts` with a versioned `moomoo-my-2026-12` profile for US and Bursa sell-side estimates. US holdings use the Moomoo MY schedule, not Moomoo Financial Inc.'s US-resident tariff.
- Added standard US order and sub-one-share fractional pricing, settlement/SEC/CAT sell-side charges, Malaysian stamp duty converted using a valid USD/MYR quote, and Bursa commission/platform/clearing/stamp-duty/SST rules.
- Bursa listed ETF stamp-duty exemption is dated through 31 December 2028. SST is applied to the instrument classes in the published Moomoo MY scope, not ordinary shares.
- `REDUCE_25` scenarios now expose gross proceeds, estimated sell fees, net proceeds and net cash after fees separately. US net proceeds are withheld if the USD/MYR quote needed for Malaysian stamp duty is missing.
- Added focused fee tests and `docs/MOOMOO_FEES.md`. The calculation remains read-only; no broker integration, execution, or holdings mutation.
- Official sources: https://www.moomoo.com/my/support/topic9_136, https://www.moomoo.com/my/support/topic9_137, https://www.moomoo.com/my/support/topic9_193.
- Validation: PR #66 merged to `main` at `46bf2f3988bbe0f315921209e744ddf895e955a0`. GitHub Actions Validate run `47138578749` and CI run `47138579260` passed; CI included TypeScript build, Vitest and Cloudflare deployment dry run. Cloudflare Workers Builds production deployment is triggered from `main` and remains unverified here; no production deployment claim is made.


## Moomoo buy-fee and combined-wallet buying power follow-up

- [x] Extend the versioned Moomoo MY fee engine with buy-side estimates; SEC and Trading Activity Fees remain sell-only.
- [x] Apply automatic estimated buy fees to Potential Buy analysis and use the estimated total purchase cost in the affordability calculation.
- [x] Calculate buying power from both USD and MYR wallet balances, converted to the target ticker currency using a fresh USD/MYR quote. Preserve native wallet balances and native-currency portfolio/concentration calculations.
- [x] Withhold combined buying power and cash-after-buy conclusions when a fresh FX quote is unavailable; show native wallet balances rather than assuming a 1:1 rate or silently ignoring the foreign wallet.
- [x] Add an authenticated fee-estimate endpoint for Buy/Sell transaction review. A blank fee field is populated from the estimate; users can enter the actual broker fee instead.
- [x] Display both wallet balances and the combined MYR equivalent. No automatic FX transfer, broker integration, order or wallet mutation is performed.
- [x] Add regression tests for buy-side fee components and combined USD/MYR wallet conversion.
- [x] GitHub Actions CI run [#460](https://github.com/fizminho/chatbot/actions/runs/47144069461) passed TypeScript build, Vitest and Wrangler deployment dry run.
- [x] GitHub Actions Validate run [#860](https://github.com/fizminho/chatbot/actions/runs/47144069451) passed npm audit, TypeScript build, browser JavaScript syntax check, Vitest, Python unit tests and Wrangler deployment dry run.
- [x] PR [#67](https://github.com/fizminho/chatbot/pull/67) squash-merged to main as `349132d7cc4a42267d641038e698d7fcc78a0ebf`.
- [ ] Verify Cloudflare Workers Builds production deployment and iPhone UI separately. Production deployment is not claimed until independently confirmed.

**Accounting boundary:** Combined buying power is an indicative cross-currency affordability estimate, not a ledger conversion. Recorded trades continue to post against the holding's native currency wallet. If the real broker debits the other wallet or performs an FX conversion, record the actual currency transfer/debit in the cash ledger before relying on per-wallet balances. FX spread and conversion charges are not estimated.


## AI-ranked traded-value decliners shortlist

- Fetch a wider provider-ranked daily decliner universe (up to 100 per market) from Yahoo Finance (US) and Oanor (Bursa); retain source price, daily percentage change and volume.
- Calculate traded value deterministically as close × volume. Gemini is the primary selector; ILMU Nano is the fallback. Both can select only tickers present in the supplied candidate pool and cannot provide or alter prices, volume or traded value.
- Select up to 10 declining ordinary-share candidates per market, prioritising traded value. If both AI providers are unavailable or return invalid symbols, fall back to deterministic traded-value ranking.
- Pass selected tickers into existing Potential Buy analysis with separate USD and MYR budgets, fee estimates, affordability and risk calculations.
- Show source pool size, AI provider (or deterministic fallback), daily change and traded value. Cache completed shortlists for 30 minutes.
- ILMU Nano is invoked directly as the free fallback; this task does not call paid ILMU portfolio-analysis models or reserve from the RM20 paid-model budget.
- Guardrails: traded value is not proof of net selling pressure or institutional distribution. AI ranking is advisory; deterministic market data and Potential Buy calculations remain authoritative.


### Trade impact confirmation preview
- [x] Buy and sell review now includes position-before, transaction impact and projected-position sections, using the existing dashboard valuation and deterministic weighted-average rules.
- [x] Buy preview includes existing quantity, average cost and cost basis, purchase value/fee, projected quantity, fee-inclusive new average cost and cost basis, plus projected unrealised P/L at the latest available Yahoo daily close.
- [x] Sell preview validates that the requested quantity does not exceed the holding, allocates cost basis at the existing average cost, deducts selling fees from trade-level realised P/L, and shows remaining quantity/cost basis/average cost and projected unrealised P/L.
- [x] Historical realised P/L is labelled unavailable when the existing transaction history cannot be reconciled. Missing market prices withhold projected market value and unrealised P/L.
- [x] USD and MYR amounts remain in each holding's native currency. Combined wallet buying power remains an affordability indicator only and does not merge accounting balances or transfer funds.
- [ ] Production deployment and iPhone Safari visual acceptance remain pending.


## AI commentary numeric-validation change — 4 December 2026

- Removed the post-generation numeric-claim rejection from both ILMU and Gemini portfolio commentary. Explanatory or derived figures no longer cause an otherwise valid response to be discarded solely because they are not exact numeric tokens in the deterministic report JSON.
- Kept response-shape/size checks, deterministic report calculations and decision/risk logic, ILMU spend reservations and the RM20 cumulative budget, provider routing, and deterministic fallback for genuinely unusable provider responses.
- Prompts continue to instruct providers to ground financial figures in supplied evidence and not perform financial arithmetic. This is an instruction, not a hard numeric-token validator.
- Automated tests cover explanatory numeric figures for both providers. Production deployment and iPhone Safari visual acceptance remain separate validation items.

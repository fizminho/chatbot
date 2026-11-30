# Portfolio Bracket Advisor Bot — Design & Build Plan

**Target:** 100% Cloudflare free tier + Gemini API free tier. The Worker itself is the chatbot: it serves the chat web page and the `/api/chat` endpoint. No Telegram. No Moomoo link in v1 (holdings are entered manually).
**For:** an implementing agent. Follow phases in order. Tick each checklist item. Do not skip acceptance tests.


> **Implementation status: 1 December 2026**
>
> This section is the current source of truth for delivery status. A checked item means the code, tests or live behaviour described below has been implemented and verified to the level stated. A checked item does not automatically mean the latest change is deployed to production.
>
> ### Completed
> - Cloudflare Worker application, D1/KV bindings, Cloudflare Access JWT protection and same-origin API checks. The user confirmed Access sign-in works.
> - Holdings and cash command flow: create position, buy, sell, view holdings, set cash and manual NAV. User-tested AAPL creation, buy and partial sale; weighted average cost and realised P/L reconciled correctly.
> - Yahoo Finance daily OHLC retrieval, 15-minute KV caching, manual-price fallback and exchange-timezone candle dates.
> - Technical indicators: SMA/EMA, RSI, Bollinger Bands, ATR, swing levels and deterministic signal.
> - Native-currency valuation, cost basis, realised/unrealised P&L, position and cash weights, 25% concentration review, and stop-level risk scenario. USD and MYR are intentionally reported separately.
> - Deterministic stop/TP brackets, reward/risk flags and separate 50% unrealised-gain lock floor.
> - Read-only position management advisor and daily-candle monitoring history, including status/level comparisons and safeguards against fabricated snapshot dates.
> - Python reference implementations and unit tests for indicators, brackets, portfolio calculations, portfolio risk, management advice and monitoring history. TypeScript/Vitest tests are also included.
> - README and this plan document the current architecture and deployment workflow.
>
> ### Partially complete
> - Portfolio management commands are implemented, but the full original five-position import acceptance scenario has not been recorded as a completed end-to-end test.
> - Portfolio report works in native currency. Cross-currency conversion and a single consolidated base-currency portfolio total are not implemented.
> - Market data uses the latest available Yahoo daily close, not a live intraday quote. A 15-minute cache is used; a comprehensive stale-data policy/indicator is still pending.
> - Monitoring history is captured when `/report` runs. It is not yet captured automatically in the background.
> - The web chat and command interface work, but the original mobile UI polish, Markdown table rendering, quick-action chips, typing indicator and full chat-history experience are not all complete.
>
> ### Not implemented yet
> - Gemini function-calling agent and natural-language portfolio commentary. Free-text currently has no live Gemini tool loop.
> - FX provider/rate freshness policy, USD/MYR conversion, base-currency weights and consolidated portfolio risk.
> - Beta-based concentration screening.
> - Progressive profit-lock ladder / high-watermark trailing logic. The current 50% gain-lock floor is a separate calculation from the technical stop and is not a true trailing stop.
> - Cloudflare Cron Trigger for automatic daily monitoring snapshots or alerts.
> - Moomoo/OpenD integration, email alerts, position sizing and order placement (order placement remains a non-goal for the read-only product).
>
> ### Validation and deployment
> - Latest GitHub Actions validation passed on commit `2912e8f71b1d9dd3da4a41f51af59bca250c0ef3`, including build, Vitest, Python unit tests and Wrangler deploy dry-run.
> - Cloudflare Workers Builds is configured to deploy from `main`; the latest production deployment was not independently checked as part of that validation. Treat CI success and production deployment as separate statuses.
> - The production report previously showed an AAPL daily snapshot, confirming that the monitoring-history path and D1 table were live at that point.

---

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
- No paid services.

### Core design rule
**All numbers are computed in code (TypeScript). Gemini only calls tools, interprets computed results and writes prose.** Gemini must never do arithmetic or invent prices, levels, or indicators. If a number is not in a tool result, it must not appear in the report.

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
   ├─ free-text → agent loop
   │      Gemini (function calling) ⇄ tools
   │         ├─ get_portfolio()          → D1
   │         ├─ get_market_data(ticker)  → Yahoo chart endpoint (+ KV cache)
   │         ├─ get_fx(pair)             → Yahoo (MYR=X) (+ KV cache)
   │         └─ compute_report()         → pure functions (indicators, brackets, weights)
   ├─ D1: holdings, transactions, settings, chat_messages
   ├─ KV: market-data cache, rate-limit counters
   └─ Cron Trigger (optional): refresh cache
```

### Stack
| Concern | Choice |
|---|---|
| Runtime | Cloudflare Workers (TypeScript, `wrangler`) |
| Storage | D1 (holdings/transactions), KV (cache/state) |
| LLM | Gemini API (free tier, Flash-class model; model name in env var `GEMINI_MODEL`) |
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
| `get_fx` | `pair` (e.g. `USDMYR`) | rate, as_of |
| `compute_report` | `scope`: `all` or `ticker` | full computed report object (see §5). Calls the other functions internally, so Gemini normally needs only this one |

**Preferred flow:** Gemini calls `compute_report` once, receives everything, then writes prose. Fewer model round trips, fewer failure points. Keep the other tools for narrow questions ("what's NVDA's RSI?").

---

## 5. Computation modules (pure functions, unit-tested)

File: `src/calc/*.ts`. No I/O inside these.

### 5.1 Indicators (from daily closes/highs/lows)
- SMA(10, 20, 30, 60)
- RSI(14) (Wilder smoothing)
- Bollinger(20, 2σ): mid, upper, lower
- ATR(14) (Wilder), and `atr_pct = ATR / last`
- 20-day swing low / swing high
- Composite signal (simple, documented): count of bullish vs bearish among {RSI<30 bullish-oversold, RSI>70 bearish-overbought, price>SMA20, price>SMA60, price<BB lower bullish-reversion, price>BB upper bearish}; output `bullish_count`, `bearish_count`, `label` (Positive / Neutral / Negative).

### 5.2 Portfolio
- Position value (native currency), converted to base currency using `get_fx`.
- Weight = position value in base / total in base (including cash and MMF). **Weights must sum to 100% ± 0.1%.** Assert this in tests.
- Unrealized P&L (native and base), return %.
- Concentration flags: any single position > 25% of portfolio; any equity with beta > 1.5 and weight > 15%.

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
- Round to the instrument tick size (2 dp for USD names, 3 dp for MYR sub-RM1 stocks).
- If `RR_TP1 < 1.0`, set `flag: "weak_reward_risk"` and the report must say so plainly.
- If `stop >= last` or `TP1 <= last`, drop the bracket and set `flag: "no_valid_bracket"`.
- Money-market funds: `bracket: null`, reason `"cash-equivalent"`.
- Also output stop and TP distances as % vs last **and** vs avg cost.

### 5.4 Worst case
- Sum of (stop − avg_cost) × qty per position, converted to base currency → `worst_case_loss_base` and as % of portfolio. Report this number explicitly.

---

## 6. Gemini integration

- Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, key sent via header `x-goog-api-key`. **Verify the current model name and function-calling schema in the official Gemini docs before coding;** do not hardcode from memory.
- Loop: send user message + system prompt + tool declarations → if response has `functionCall` parts, execute them and append `functionResponse` → repeat until text. Cap at 4 iterations.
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

Free-text messages (e.g. "should I set my TP and SL?") go to the Gemini agent loop.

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
- [ ] Cloudflare account, `wrangler` installed and logged in
- [ ] Gemini API key from Google AI Studio
- [ ] `wrangler init` TypeScript project; `vitest` configured
- [ ] Configure static assets (`public/`) in `wrangler.toml`
- [ ] Create D1 database and KV namespace; add bindings
- [ ] Apply `schema.sql` to D1
- [ ] Set secrets and vars

**Done when:** `wrangler dev` serves a placeholder page at `/` and returns 200 on `/health`.

### Phase 1 — Chat shell + auth
- [ ] `public/index.html`, `app.js`, `style.css`: message list, input, typing indicator, quick-action chips, markdown rendering with sanitizing
- [ ] `POST /api/chat` returns an echo
- [ ] Auth: Cloudflare Access with JWT verification, or passcode login + signed cookie + lockout
- [ ] KV rate limiting
- [ ] Chat history saved to D1; `GET /api/history`
- [ ] Deploy to `*.workers.dev`

**Done when:** an authenticated browser can chat (echo) and reload history; an unauthenticated request to `/api/chat` returns 401; the page is usable at phone width.

### Phase 2 — Holdings management
- [x] D1 access layer and portfolio persistence
- [x] `/newpos`, `/add`, `/sell`, `/holdings`, `/nav`, `/cash`, `/import`, `/help` command handlers
- [x] Weighted-average cost logic with fees
- [x] Ticker mapping `.BMS → .KL`
- [x] Input validation and command error handling

**Status:** Core command flow and buy/sell accounting are implemented. AAPL position creation, 10-share buy, 3-share sale and resulting 7-share holding were user-tested; transaction replay produced USD 58.70 realised gain. The original five-position import scenario remains an outstanding acceptance test.

### Phase 3 — Market data
- [x] Yahoo chart fetch (1y daily) for US and `.KL` symbols, with User-Agent header, timeout and error handling
- [x] Parse daily OHLC, drop null/invalid bars; missing-data errors are isolated per holding
- [x] KV cache with 15-minute TTL
- [x] Fallback to `manual_price` when Yahoo has no data
- [ ] Detect stale data explicitly and add FX `USDMYR` (or `MYR=X`) with cache

**Partially complete:** `/report` retrieves the latest available daily close and up to six months of OHLC history, cached for 15 minutes. A request refreshes at most 12 symbols to stay within the free Worker request budget. FX and explicit stale-data detection remain pending. The provider requests one year of daily OHLC history for 52-week levels. The report uses the latest available daily close, not an intraday quote; a complete stale-data policy remains pending.

### Phase 4 — Calculation engine (pure functions)
- [x] Indicators (SMA/EMA 10, 20, 30, 60; Wilder RSI(14); Bollinger(20, 2σ); Wilder ATR(14); 20-bar high/low; composite signal)
- [ ] Portfolio math with FX conversion; weights sum to 100%
- [x] Deterministic bracket rules (ATR stop, capped max loss, resistance-aware TP1/TP2, reward/risk flags, native tick rounding, separate 50% unrealised-gain lock floor)
- [x] Native-currency worst-case loss at all current equity/ETF stops, with incomplete-data safeguards
- [ ] `compute_report` orchestrator returning one JSON object
- [x] Vitest fixtures for rising/flat markets, insufficient history, malformed candles, ATR gaps and bracket edge cases; Python standard-library reference checks

**Partially complete:** native-currency valuation, position weights, concentration review and stop-level worst-case loss are implemented and tested separately for USD and MYR. FX conversion, beta-based concentration screening and the full base-currency report orchestrator remain pending. Native-currency brackets and risk summaries are shown per position/currency.

### Phase 4.5 — Position management advisor
- [x] Deterministic read-only position states: stop breached/watch, TP1/TP2 reached, protect gains, review weak reward/risk, monitor
- [x] Partial-profit prompt at TP1 without imposing a fixed trim percentage
- [x] Negative signal and overbought RSI shown as cautions, never automatic sell signals
- [x] Python reference implementation and standard-library tests
- [x] Report integration; no order placement or automatic holdings changes

### Phase 5 — Gemini agent
- [ ] Verify current Gemini model name and function-calling request format in official docs
- [ ] Tool declarations and dispatcher
- [ ] Agent loop (max 4 iterations), low temperature
- [ ] System prompt from §6
- [ ] Error handling: 429/5xx → fallback template
- [ ] Guardrail: if model response contains numbers not found in the tool output, log a warning (simple regex check; v1 can log only)

**Done when:** asking "should I set my take profit and stop loss based on my portfolio?" returns a report in the required structure, and every number matches `compute_report`.

### Phase 6 — Hardening
- [x] Per-chat rate limiting in KV (best-effort under concurrent requests; stronger atomicity remains a hardening item)
- [ ] Structured logging (no secrets, no full portfolio dumps)
- [ ] Optional: SSE streaming of the final answer
- [x] Timeout and error handling for Yahoo market-data fetches (review other fetches individually before claiming universal coverage)
- [ ] Data freshness line in each report (`source`, `as_of`)
- [ ] Disclaimer line present
- [x] README with setup steps, current capabilities and command list

**Done when:** simulated Yahoo failure, Gemini 429, and bad user input all produce a graceful message.

### Phase 7 — Optional extras (after v1 is stable)
- [ ] Cron Trigger: daily cache refresh; show a "stop/TP crossed" banner in the chat on next visit (optional: email alert via free provider)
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
- Beta and P/E are not in the chart endpoint; treat as optional, omit if unavailable rather than guessing.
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

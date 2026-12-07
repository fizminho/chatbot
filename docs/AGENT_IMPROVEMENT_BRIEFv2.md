# Agent Brief: Improve Decision-Making, Calculations, Analyser and AI in `chatbot-main` (Sembang / Portfolio Bracket Advisor)

> **Audience:** an autonomous coding agent with repo access.
> **Priority order:** (1) decision quality (including the Daily Losers pipeline, §16), (2) calculation correctness, (3) analyser depth, (4) AI reliability, (5) hygiene.
> **Golden rule:** this is a **read-only advisor**. Never add trade execution, never present a score as a probability of profit, never let the LLM compute numbers.

---

## 0. How to use this brief

1. Read Section 1 (constraints) and Section 2 (what exists today) fully before touching code.
2. Work through the phases in Section 12 **in order**. One phase = one PR (or a small set of PRs). Do not mix refactors with behaviour changes.
3. Every behaviour change ships behind a flag, runs in **shadow mode first** (computed and logged, not shown as the answer), and has tests (TypeScript Vitest **and** a Python reference test where the repo already follows that pattern).
4. When this brief says "verify", the original analyst did **not** fully read that code. Read it, then decide. Do not trust this document over the source.

### Files the analyst read closely
`src/calc/indicators.ts`, `brackets.ts`, `trailing.ts`, `management.ts`, `position-sizing.ts` (first half), `portfolio.ts`, `combined-portfolio.ts`, `opportunity.ts`, `exit-plan.ts` (first half), `evidence.ts` (first part), `news-assessment.ts`, `portfolio-risk.ts` (first part), `src/data/yahoo.ts`, `src/ai/router.ts`, `src/ai/gemini.ts` (prompt + first 120 lines), README.

### Files you MUST read before coding (not fully reviewed)
`src/calc/report.ts` (the orchestrator), `src/index.ts` (884 lines: routes, cron, chat), `src/portfolio.ts`, `src/calc/position-scenarios.ts`, `accumulation.ts`, `fees.ts`, `stop-protection.ts`, `freshness.ts`, `fx.ts`, `src/news/*`, `src/ai/ilmu.ts`, `src/ai/shortlist.ts`, `src/data/movers.ts`, all `migrations/*.sql`, `docs/DAILY_LOSERS.md`, `docs/HOLDINGS_EXIT_POLICY_AUDIT.md`, `docs/NEWS_AWARE_ANALYSIS_PLAN.md`, `docs/PLAN.md` (skim headings; it is 128 KB), `.github/workflows/*.yml`, `python/*`.

---

## 1. Hard constraints (do not violate)

| # | Constraint | Why |
|---|---|---|
| C1 | No order placement, no broker APIs, no "buy X shares now" instructions. | Product is read-only by design. |
| C2 | USD and MYR are never silently added. Combined values only via `calculateCombinedPortfolio` with a validated, fresh `MYR=X` rate. Missing FX → withhold, do not fall back to native-sleeve percentages for portfolio-wide claims. | Existing invariant, heavily tested. |
| C3 | All numbers come from deterministic code. LLM output must never introduce a number that is not in the supplied JSON. | Core trust model. |
| C4 | Do not rename or remove existing JSON fields in `ComputedReport` or API responses. Add new fields; deprecate old ones only after the UI no longer reads them. `public/app.js` (142 KB) consumes them. | UI and tests depend on them. |
| C5 | Cloudflare Workers **free-plan budget**: the report refreshes at most 12 Yahoo symbols per invocation. Any new market data (benchmarks, FX history, longer ranges) must be cached in KV with long TTLs and refreshed in the cron job, and must be counted against the budget. | README states this limit. |
| C6 | Every new calc function needs: TS implementation, Vitest tests, and (where a `python/*_reference.py` sibling pattern exists) a Python reference + `unittest`. CI (`.github/workflows/ci.yml`, `validate.yml`) must stay green. | Repo convention. |
| C7 | No secrets in code, logs, prompts or fixtures. No portfolio JSON in logs. | README security section. |
| C8 | No look-ahead bias in any backtest or feature (only candles with timestamp ≤ decision date). | Otherwise results are fiction. |
| C9 | Do not hard-code tickers in logic or prompts (currently done for `18003765.FD` and `SPUS`; fix it, see §9.1). | Maintainability and correctness. |
| C10 | Keep hard risk gates (stop breached, stale data, IPO/limited history, concentration) **above** any score or news. | Existing safety property. |

---

## 2. Current-state audit (grounded in the code)

### 2.1 Decision-making is fragmented and mostly rule ladders

There are at least **five separate "decision" layers**, each an `if/else` priority ladder with its own vocabulary:

| Layer | File / function | Output vocabulary |
|---|---|---|
| Position management | `calc/management.ts` `advisePosition` | `status` (stop_breached, stop_watch, tp1_reached, protect_gains, review_risk, monitor, …) and `actionLabel` (Hold / Wait / Add Candidate / Reduce Risk / Exit Review) |
| News overlay | `calc/news-assessment.ts` `positionDecision` | `decision`: reduce_risk / hold / wait / review_thesis |
| Opportunity | `calc/opportunity.ts` `analyseOpportunity` | `verdict`: potential_setup / wait_for_better_entry / hold_manage_existing / avoid_adding_risk / insufficient_data |
| Exit plan | `calc/exit-plan.ts` | sell_tp1_partial / sell_tp2_remaining / sell_all_stop / hold / unavailable |
| Scenarios | `calc/position-scenarios.ts` | HOLD / REDUCE_25 / WAIT / BUY_MORE (illustrative) |

Problems:
- **No unified state.** A holding can be "Hold" in one layer and "reduce_risk" in another; the LLM is told to reconcile them in prose.
- **No memory.** Decisions are recomputed daily from scratch. There is no hysteresis, so a price hovering near a threshold can flip the label every day (whipsaw).
- **No calibration and no outcome tracking.** Nothing records "what did we say, and what happened next". The `evidence.ts` score is explicitly a *completeness* index ("never a probability"), so there is no measure of whether decisions are any good.
- **No notion of conviction vs data quality.** Confidence today means "how many bars we have", not "how strong is the case".
- **No regime awareness.** The same rules apply in a strong trend and in a choppy range.
- **No thesis awareness.** A trend-following holding and a mean-reversion/value holding are judged identically.

### 2.2 The opportunity verdict barely discriminates

In `brackets.ts`, TP1 = `last + 1.5 × risk` and TP2 = `last + 2.5 × risk`, where `risk = last − stop`. Therefore `riskReward1` is **≈1.5 by construction** unless a nearby resistance caps TP1. In `opportunity.ts`, `setupStatus = "potential_setup"` whenever data is fresh, mode is `standard` and `riskReward1 ≥ 1`, i.e. almost always. The verdict then only checks cash and the 25% concentration cap.

Consequences:
- "Reward/risk" is not information; it is a restatement of a multiplier.
- There is **no trend filter, pullback-quality test, momentum confirmation, volume check, relative-strength check or event-risk check** before something is a "potential setup".
- The daily-losers discovery (`docs/DAILY_LOSERS.md`, `src/data/movers.ts`) feeds decliners into this engine. Without a stabilisation test, this is a falling-knife funnel.

### 2.3 The technical signal mixes incompatible philosophies

`calculateIndicators` builds `bullishCount`/`bearishCount` from:
- RSI < 30 → bullish (mean reversion) and RSI > 70 → bearish
- Close above SMA20 / SMA60 → bullish (trend following)
- Close below lower Bollinger → bullish, above upper → bearish

In a healthy uptrend: price > SMA20 (+1 bull), > SMA60 (+1 bull), > upper band (+1 bear), RSI > 70 (+1 bear) → "Neutral". In a sharp downtrend: below SMAs (+2 bear), below lower band (+1 bull), RSI < 30 (+1 bull) → "Neutral". The strongest trends are therefore systematically labelled **Neutral**, and the rule agreement text admits the votes are correlated. The standard signal also returns `null` unless 60 bars exist (SMA60 required).

### 2.4 Stops, targets and trailing

- `calculateBracket`: `stop = max(min(volatilityStop, technicalStop), lossCap)`. Taking `min` selects the *wider* stop; the 20% loss cap frequently decides the result, so the stop is often a percentage, not a market-structure level. The ATR multiplier (2 / 2.5 / 3) depends on a per-holding `volatilityClass` input (`VolClass` from `commands.ts`). `exit-plan.ts` / `report.ts` derive a *different* volatility class from ATR%. **Verify and unify** into one definition.
- Tick size is only `0.01` (or `0.001` for MYR < 1). Bursa and US tick rules are more varied. **Verify against the official Bursa Malaysia tick table before implementing; do not use numbers from memory.**
- `trailing.ts`: watermark is the **highest close**, not highest high; it **resets** on added shares / cost-basis change (the previous stop is kept, but the reference high is lost); only one multiplier (2.5) with no regime or profit-stage tightening.
- Stops are evaluated on **daily closes** only. `YahooDailyData` already contains `regularMarketPrice` / `regularMarketTime`, which are not used for breach alerts.

### 2.5 Accounting and risk analytics gaps

- `portfolio.ts` `replayTrades`: average-cost method only. No FIFO/lot tracking, no dividends, no split handling in the replay, no time-weighted or money-weighted return.
- `combined-portfolio.ts` converts **market values** at today's rate. There is no historical FX at trade date, so MYR P/L cannot be split into price effect vs FX effect (a USD holding is also an FX position for a MYR-based owner).
- `portfolio-risk.ts` is a **stop-level scenario** only. No correlation, volatility, beta, VaR/ES, drawdown, sector/cluster concentration or risk contribution. README lists "beta-based concentration checks" as pending.
- `position-sizing.ts`: fixed fractional (1% per position, 5% aggregate, 25% weight). Reasonable defaults, but no volatility scaling by correlation cluster and no Kelly-style cap.

### 2.6 AI layer

- `PORTFOLIO_SYSTEM_INSTRUCTION` (`src/ai/gemini.ts`) is one very long joined string with **duplicated rules** (the combined-MYR rule appears twice) and a **hard-coded ticker** (`18003765.FD`).
- The Gemini path validates only shape/size and (per README) **logs** numeric claims not found in the report. The router comment says an ILMU response "rejected by numeric evidence validation" is treated as `invalid_response`. **Verify** whether `ilmu.ts` actually rejects and whether Gemini only logs; unify to one rejecting validator.
- News tone / materiality are keyword-based (`src/news/context.ts`, `rss.ts`). The prompt is appropriately sceptical, but the underlying signal is weak.

### 2.4b Hygiene findings

- Two migrations share the `0005` prefix (`0005_holding_ai_analyses.sql`, `0005_transaction_currency.sql`). Works today, but ordering depends on filename sorting. Do **not** rename applied migrations; start new ones at `0011`.
- `src/index.ts` (884 lines), `src/portfolio.ts` (450), `public/app.js` (142 KB single file) are large. Refactor **separately** from decision changes.
- KV rate limiter is a non-atomic read/modify/write (README admits this).
- Python reference tests and TS tests are separate suites; confirm CI runs both.

---

## 3. Target architecture: a unified Decision Engine v2

Create `src/calc/decision/` with pure, deterministic, side-effect-free functions.

```
src/calc/decision/
  types.ts            // DecisionV2, Features, Regime, Gate, Action enums
  regime.ts           // classifyRegime()
  features.ts         // extractFeatures()
  weights.ts          // regime/thesis weight tables (data, not logic)
  gates.ts            // evaluateGates()  (hard gates, first match wins)
  score.ts            // composite score, coverage, conviction
  transition.ts       // hysteresis state machine
  explain.ts          // drivers, counter-evidence, review triggers
  index.ts            // decidePosition(input): DecisionV2
python/decision_reference.py  + test_decision_reference.py
test/decision/*.test.ts
```

### 3.1 Pipeline (per held position)

```
inputs → gates → regime → features → weighted score → conviction → candidate action
       → hysteresis vs previous journal entry → DecisionV2 (+ explanation, triggers)
```

1. **Inputs** (all already available in the report or journal): candles (≥ 60 preferred), indicators v2 (§4), bracket v2 (§5), trailing state, position quantity/avg cost/weight, combined concentration, risk contribution (§8), news summary, freshness, instrument config (§9.1), previous decision.
2. **Gates** (hard, first match wins; they outrank score and news, preserving C10):
   - G1 invalid / insufficient position data → `WAIT_DATA`
   - G2 stop breached on latest close → `REDUCE_RISK` (hard)
   - G3 market data stale/unknown → `WAIT` (no add-assessment allowed)
   - G4 IPO early / limited history → `WAIT` with provisional flags (keep existing behaviour)
   - G5 concentration > 25% of complete combined NAV → action is at best `HOLD_NO_ADD`, and `TRIM_REVIEW` is raised
   - G6 portfolio stop-exposure cap exceeded (5% NAV default) → `REDUCE_RISK` is suggested for the largest risk contributors
   - G7 (optional, §7) known earnings/event within 3 trading days → conviction is capped to `low` and add-candidates are blocked
3. **Regime** (§4.4): `TREND_UP`, `TREND_DOWN`, `RANGE`, `TRANSITION`, `UNKNOWN`, plus a `HIGH_VOL` overlay flag.
4. **Features**: normalised to `[-1, +1]` or `null` (missing). Missing features **reduce coverage/conviction**; they are never silently treated as 0.
5. **Score**: `S = Σ(w_i · f_i) / Σ(w_i)` over **available** features only, with weights chosen by regime and thesis type.
6. **Conviction**: `conviction = |S| × coverage × agreementFactor`, bucketed High / Medium / Low. `coverage = Σ(w available) / Σ(w all)`. If coverage < 0.6, conviction is capped at Low. This is **not** a probability.
7. **Action mapping** and **hysteresis** (§3.4).
8. **Explanation**: top-3 drivers by `|w·f|`, top-2 counter-evidence items, invalidation level, review triggers.

### 3.2 Action vocabulary and backward compatibility

New actions: `ADD_CANDIDATE`, `HOLD`, `HOLD_NO_ADD`, `WATCH`, `TRIM_REVIEW`, `REDUCE_RISK`, `EXIT_REVIEW`, `WAIT`, `WAIT_DATA`.

Provide `legacyActionLabel` mapping into the existing `actionLabel` enum (`Hold | Wait | Add Candidate | Reduce Risk | Exit Review`) and the news-overlay `decision` enum (`reduce_risk | hold | wait | review_thesis`) so the UI and existing tests keep working:

| v2 action | `actionLabel` | news-overlay `decision` |
|---|---|---|
| ADD_CANDIDATE | Add Candidate | hold (never "buy") |
| HOLD, HOLD_NO_ADD, WATCH | Hold | hold |
| TRIM_REVIEW | Reduce Risk | review_thesis |
| REDUCE_RISK | Reduce Risk | reduce_risk |
| EXIT_REVIEW | Exit Review | review_thesis |
| WAIT, WAIT_DATA | Wait | wait |

### 3.3 Output contract

```ts
export interface DecisionV2 {
  policyVersion: "decision_v2.0";
  ticker: string;
  asOfDate: string;                 // YYYY-MM-DD of the latest valid candle
  action: ActionV2;
  legacyActionLabel: "Hold" | "Wait" | "Add Candidate" | "Reduce Risk" | "Exit Review";
  score: number | null;             // -1..+1
  conviction: "high" | "medium" | "low" | "none";
  coverage: number;                 // 0..1 share of weight with available features
  regime: Regime;
  highVol: boolean;
  gatesTriggered: string[];         // e.g. ["concentration_over_25"]
  drivers: Array<{ key: string; contribution: number; text: string }>;
  counterEvidence: Array<{ key: string; contribution: number; text: string }>;
  invalidation: { level: number | null; basis: string };   // where the thesis is wrong
  reviewTriggers: Array<{ condition: string; level: number | null }>;
  nextReview: string;               // e.g. "next daily close" / "after earnings"
  dataQualityFlags: string[];
  previousAction: ActionV2 | null;
  transition: "unchanged" | "escalated" | "de-escalated" | "held_by_hysteresis";
  isProbability: false;
}
```

### 3.4 Hysteresis (anti-whipsaw) rules

Use the latest rows from `monitoring history` / the new `decision_journal` (§6).

- **Escalation (more defensive)** by gate → immediate.
- **Escalation by score** (e.g. `HOLD → TRIM_REVIEW`): requires score ≤ −0.25 on **2 consecutive** snapshots, or ≤ −0.45 once.
- **De-escalation (less defensive)** (e.g. `REDUCE_RISK → HOLD`): requires score ≥ the entry threshold **+ 0.10 buffer** on 2 consecutive snapshots, **and** no active gate.
- `ADD_CANDIDATE` requires all conditions in §3.5 on **2 consecutive** snapshots.
- If a transition is blocked, return the previous action with `transition: "held_by_hysteresis"` and an explanation.
- Pure function: pass `previousDecisions: Array<{action, score, asOfDate}>` in, never read the DB inside.

### 3.5 ADD_CANDIDATE: a proper entry-quality test (replaces the near-automatic `potential_setup`)

All must hold (initial hypotheses; defaults, see §10.4):
1. No hard gate active; data fresh; `standard` mode (≥ 60 bars preferred).
2. Regime is `TREND_UP`, **or** `RANGE` with price at/near support and a stabilisation signal.
3. Composite score ≥ +0.45 and coverage ≥ 0.7.
4. **Structural** reward/risk ≥ 2.0 (targets from structure, see §5.2), and breakeven-win-rate check passes (§5.3).
5. Pullback quality: entry within ≤ 1.0 ATR of SMA20 *or* breaking a Donchian-20 high on volume ≥ 1.2× 20-day average; not extended > 2.5 ATR above SMA20.
6. Stop distance ≤ 3 ATR (otherwise the position size to respect the 1% rule becomes unattractively small).
7. Relative strength vs benchmark over 60 days ≥ 0.
8. Projected combined weight ≤ 25% and projected aggregate stop-exposure ≤ cap.
9. No known earnings within 3 trading days.
10. **News can never create or upgrade** an `ADD_CANDIDATE`. Negative material news blocks it.

For **daily-loser (mean-reversion) candidates** require, in addition: a stabilisation pattern (e.g. higher low vs previous 3 bars, close above prior day's high, volume contraction after a capitulation spike), RSI turning up from < 35, and **no material negative event** in recent news (capital raise, debt/liquidity, regulatory/legal). Otherwise verdict = `wait_for_better_entry`. Zero qualifying candidates is a valid result.

### 3.6 Thesis awareness

Add an optional per-holding `strategy` tag: `trend | pullback | value | income | unknown` (default `unknown`, treated as `trend` with a regime check). Weight tables (§4.5) vary by tag. A `value`/`income` holding must not be flagged `EXIT_REVIEW` purely because it is below SMA60; it gets `TRIM_REVIEW`/`WATCH` plus a thesis-review trigger.

### 3.7 Portfolio-level action queue (new)

Compute a ranked "needs attention today" list across all holdings:

```
priority = 100·[stop breached]
         +  40·[stop within 0.5 ATR]
         +  30·[concentration > 25%]
         +  25·[TP1/TP2 reached, plan pending]
         +  20·[risk-contribution rank 1–2 and score < 0]
         +  15·[stale data]
         +  10·[decision escalated since yesterday]
```

Return the top 5 with one-line reasons. This is what the chat and the cron summary should lead with.

---

## 4. Indicators v2 (feeds the engine)

Keep `calculateIndicators` output **unchanged** (C4). Add a new function `calculateIndicatorsV2(candles, benchmarkCandles?)` in `src/calc/indicators-v2.ts` that returns additional fields. Mark the legacy `signal` as *display-only* once v2 is live.

### 4.1 Add these indicators (TS + Python reference + tests)

| Indicator | Definition | Min bars |
|---|---|---|
| ADX(14) | Wilder smoothing of +DM/−DM/TR → DX → ADX | 28 (use ≥ 40) |
| MACD(12,26,9) | EMA12 − EMA26, signal EMA9, histogram | 35 |
| SMA slope | linear-regression slope of SMA20 over last 10 bars, divided by ATR14 (unitless) | 30 |
| Distance from SMA20 / SMA60 in ATR | `(close − SMA)/ATR` | 20 / 60 |
| ATR% percentile | percentile rank of current ATR14/close within last 120 bars | 134 (graceful: null) |
| BB width percentile | `(upper−lower)/middle` percentile over 120 bars (squeeze detector) | 140 |
| Donchian 20 / 55 | highest high / lowest low; position of close inside channel | 20 / 55 |
| Volume ratio | latest volume / SMA20(volume); up-volume vs down-volume ratio over 20 bars | 20 |
| 52-week high/low | true 252-bar max(high)/min(low) from candles | 252 (`range=1y`, `MAX_CANDLES=260`; **verify** where `high52Week` is currently derived and that it uses highs, not closes) |
| Relative strength | 60-bar return of stock minus 60-bar return of benchmark | 61 |
| Gap statistics | median/95th percentile absolute overnight gap (open→prev close) over 60 bars. **Note:** `YahooDailyData` candles currently have no `open`; add `open` to `DatedCandle` parsing (additive change) | 60 |

Implementation notes:
- Reuse the existing `validate()` and Wilder smoothing style. Return `null`, never `NaN`.
- Do not compute on adjusted-vs-unadjusted mixtures: Yahoo chart OHLC is split-adjusted in the response; keep split-event handling in `trailing.ts` consistent.
- Keep all calculations O(n) per call; Workers CPU time is limited.

### 4.2 Benchmark data

- USD holdings: `SPY` (or `^GSPC`). MYR holdings: `^KLSE` (the symbol regex in `yahoo.ts` allows `^`). **Verify** that Yahoo returns usable data for the chosen MYR benchmark; if not, use a Bursa ETF/proxy or skip relative strength (feature = `null`).
- Fetch benchmarks **once per report**, cache in KV for 6 h (separate TTL key, as FX already does), and count them toward C5. Refresh them in the cron run.

### 4.3 Fix the contradictory signal (legacy path)

Do not edit the legacy signal's output in place. In v2, interpret oscillators **conditionally on regime**:

- `TREND_UP`: RSI 40–80 is healthy (positive contribution); RSI > 80 reduces conviction slightly, **not** bearish. Pullbacks to RSI 40–50 are *entry-quality positives*.
- `TREND_DOWN`: RSI < 30 is **not** bullish by itself.
- `RANGE`: mean-reversion semantics apply (RSI < 30 / lower band → bullish; > 70 / upper band → bearish).
- Never count RSI, Bollinger and SMA as three independent votes. Group correlated features into **families** (trend, momentum, volatility, volume, relative-strength) and cap each family's total contribution at its family weight.

### 4.4 Regime classifier (`regime.ts`)

```
if bars < 40                       → UNKNOWN
adx   = ADX14, slope = SMA20 slope/ATR, dist60 = (close − SMA60)/ATR
if adx ≥ 25 and slope > 0 and close > SMA60 → TREND_UP
if adx ≥ 25 and slope < 0 and close < SMA60 → TREND_DOWN
if adx < 20 and bbWidthPercentile ≤ 40      → RANGE
else                                        → TRANSITION
highVol = atrPctPercentile ≥ 80
```
Thresholds are starting defaults; keep them as data and see §10.4. Add a 2-bar confirmation (regime changes only after 2 consecutive bars) to avoid flicker.

### 4.5 Feature definitions and default weights (data tables in `weights.ts`)

Features (each clamped to [−1, 1], `null` if inputs missing):

| Key | Family | Formula (sketch) |
|---|---|---|
| `trend_ma` | trend | `clamp((close − SMA60)/(2·ATR))` |
| `trend_slope` | trend | `clamp(slope20 · k)` (k chosen so ±0.15 ATR/bar ≈ ±1) |
| `breakout` | trend | position in Donchian-20: +1 at new high, −1 at new low |
| `momentum_rsi` | momentum | regime-conditional mapping (§4.3) |
| `momentum_macd` | momentum | `sign(hist)·min(1,|hist|/ATR·c)` plus histogram slope |
| `rel_strength` | relative | `clamp(RS60 / 0.10)` |
| `volume_conf` | volume | up/down volume ratio mapped to [−1,1]; neutral if volume missing |
| `risk_room` | risk | stop distance in ATR: ≤ 0.5 → −1, ≥ 2.5 → +0.5 |
| `reward_room` | risk | structural RR: <1 → −1, 2 → +0.3, ≥ 3 → +0.8 |
| `news` | news | headline signal limited to ±0.15; **only negative material news may exceed ±0.15 via gate G-news (review_thesis)** |

Default weights by regime (sum need not be 1; the formula normalises):

| Feature | TREND_UP | TREND_DOWN | RANGE | TRANSITION |
|---|---|---|---|---|
| trend_ma | 0.20 | 0.25 | 0.05 | 0.15 |
| trend_slope | 0.15 | 0.20 | 0.05 | 0.10 |
| breakout | 0.10 | 0.05 | 0.10 | 0.05 |
| momentum_rsi | 0.10 | 0.10 | 0.25 | 0.15 |
| momentum_macd | 0.10 | 0.10 | 0.05 | 0.10 |
| rel_strength | 0.15 | 0.15 | 0.10 | 0.15 |
| volume_conf | 0.05 | 0.05 | 0.10 | 0.05 |
| risk_room | 0.10 | 0.05 | 0.20 | 0.15 |
| reward_room | 0.05 | 0.05 | 0.10 | 0.10 |

These are **hypotheses**. Keep the table as data so later changes touch only numbers. Keep the number of independently tunable parameters small (≲ 8 free parameters) to limit overfitting.

---

## 5. Brackets, stops, targets, trailing (v2)

Implement as `calculateBracketV2` in a new file; leave `calculateBracket` untouched and compare in shadow mode.

### 5.1 Stop

```
candidates:
  atrStop       = last − m·ATR            (m = 2.0 / 2.5 / 3.0 by regime-based volatility class)
  structureStop = swingLow(N) − 0.25·ATR  (N = 20; also consider the most recent confirmed higher low)
  gapBuffer     = 0.5 × p95 overnight gap (if available) subtracted from the chosen stop
choose: the HIGHER of atrStop and structureStop **only if** it still leaves ≥ 1.0 ATR room;
        otherwise the structure stop; then apply the max-loss cap (20%) as a safety rail, not as the primary driver.
report stopBasis: "structure" | "atr" | "loss_cap"  and warn when the cap is the binding constraint.
```
Rationale: today's `min(vol, technical)` picks the widest stop, so the loss cap often decides it and risk-per-share (and therefore TP distance) inflates.

- **Unify volatility class.** One function `classifyVolatility(atrPct, atrPctPercentile)` used by brackets, exit policy and sizing. Initial: `low` < 1.5% ATR, `high` ≥ 4%, with percentile override. Keep as defaults (see §10.4).
- **Tick sizes:** implement an exchange/price-band tick table in one module (`src/calc/ticks.ts`). **Verify against official Bursa Malaysia and US rules before coding.**

### 5.2 Targets from structure, not multiples

Today TP1/TP2 are risk multiples, which makes RR tautological. New approach:

```
resistanceCandidates = [ prior swing highs (last 60 bars), Donchian-55 high, 52-week high,
                         bollingerUpper (only in RANGE), measured move = base height projected from breakout ]
TP1 = nearest resistance above last + 0.1·ATR cushion (must be ≥ 0.75R away, else mark "no clean target")
TP2 = next resistance or measured move, capped by 52-week high
if no structure above (price at highs):
      use ATR-projection: last + k·ATR·sqrt(h)  with h = horizon bars (e.g. 20), k = 1.0 / 1.6
      and label targetMethod = "volatility_projection" (lower confidence)
riskReward = (TP − entry)/(entry − stop)   // now informative: can be 0.6 or 4.0
```
Keep the old fields (`takeProfit1`, `riskReward1` …) populated from v2 once switched; add `targetMethod` values `structure | measured_move | volatility_projection | risk_multiple` (extends the existing union; update types and UI mapping together).

### 5.3 Make RR meaningful with a breakeven win-rate check

`breakevenWinRate = 1 / (1 + RR)` (before costs; include fees from `calc/fees.ts` to get a net figure). Show it next to RR. An `ADD_CANDIDATE` additionally requires `RR ≥ 2` **or** an empirically supported hit-rate (from the decision journal, §6) above breakeven by a margin (e.g. +10 pp) with at least 30 resolved samples. Until the journal has data, require RR ≥ 2 only.

### 5.4 Trailing stop v2 (`trailing.ts` additions, keep existing behaviour as default)

- Option `watermark: "close" | "high"`. Default to `"high"` in v2 (classic Chandelier). Store `highestHigh` additively.
- **Do not reset the watermark on added shares.** Keep the global watermark and ratchet; handle the new lot with a separate *lot protective stop* (= new lot entry − m·ATR) shown as an informational value. Reason: today's reset discards a real, valid high and loosens the trailing reference exactly when exposure increases. (If you decide otherwise, document the trade-off in `docs/ARCHITECTURE_DECISIONS.md`.)
- **Profit-stage tightening:** multiplier schedule, e.g. 3.0×ATR before +1R, 2.5× after +1R, 2.0× after TP1 filled, with a **breakeven floor** (`stop ≥ avgCost` once +1.5R reached and TP1 filled). Never loosen (keep ratchet invariant).
- **Time stop (advisory):** if a position has been open ≥ N bars (default 30) with |return| < 0.5 ATR and score ≤ 0, flag `stalled_position` → `WATCH`/`TRIM_REVIEW`.
- **Intraday breach alert (optional, gated):** if `regularMarketPrice` is fresh (< 20 min old) and below the effective stop, add a `data` flag `intraday_stop_breach_possible` — informational only, **never** overrides the daily-close logic.

### 5.5 Exit plan

`calculateAutomaticExitPolicy` derives `tp1Fraction` purely from uncertainty. Keep, but (a) move instrument specifics (SPUS fractional, `18003765.FD` non-sellable, lot sizes) to the instrument config (§9.1); (b) add an **extension-based** rule: if price is > 2.5 ATR above SMA20 at TP1, raise the TP1 fraction by 0.05 (capped at 0.65); (c) after TP1 is filled, propose the stop move per §5.4.

---

## 6. Decision journal and outcome tracking (start this EARLY; it needs time to accumulate data)

This is what turns the advisor from "rules that sound sensible" into something measurable.

### 6.1 Migration `0011_decision_journal.sql` (do not renumber existing files)

```sql
CREATE TABLE IF NOT EXISTS decision_journal (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  action TEXT NOT NULL,
  legacy_action TEXT,
  score REAL,
  conviction TEXT,
  coverage REAL,
  regime TEXT,
  close REAL NOT NULL,
  stop REAL, tp1 REAL, tp2 REAL, atr REAL,
  features_json TEXT NOT NULL,       -- raw features + weights used (for later re-calibration)
  gates_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (ticker, as_of_date, policy_version)
);
CREATE INDEX IF NOT EXISTS idx_dj_ticker_date ON decision_journal (ticker, as_of_date);

CREATE TABLE IF NOT EXISTS decision_outcome (
  journal_id TEXT NOT NULL REFERENCES decision_journal(id),
  horizon_days INTEGER NOT NULL,      -- 5, 20, 60 trading bars
  fwd_return_pct REAL,
  mae_pct REAL,                       -- max adverse excursion within horizon (from lows)
  mfe_pct REAL,                       -- max favourable excursion (from highs)
  stop_hit INTEGER,                   -- 1 if low <= stop within horizon
  tp1_hit INTEGER,
  tp2_hit INTEGER,
  resolved_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, horizon_days)
);
```
Write rows idempotently (upsert by the unique key), just like monitoring history does. Journal only when a valid dated candle exists (same rule as monitoring history).

### 6.2 Outcome backfill (in the existing weekday cron)

For each journal row older than `h` trading bars without an outcome for horizon `h`: read candles (from KV cache or a bounded refetch within the 12-symbol budget; prioritise tickers with the most unresolved rows), compute forward return, MAE, MFE, stop/TP hits **using highs/lows after the decision date**, and upsert. Avoid heavy loops: process at most N rows per run (e.g. 50).

### 6.3 Decision-quality report (new endpoint/section)

Per `action` and per `regime`: count, hit-rate of "defensive" actions (did price fall further after `REDUCE_RISK`?), expectancy in R after `HOLD`/`ADD_CANDIDATE`, stop-out regret (stop hit then price recovered above entry within 10 bars), whipsaw rate (action flips per 20 bars), calibration of conviction (does High conviction outperform Low?). Show sample sizes; refuse to show percentages for n < 20 ("insufficient sample"). **Never** present these as predictive guarantees.

---

## 7. News and event-risk inputs

1. **Keep the "news never overrides gates and never creates a buy" rule.**
2. Upgrade classification from keywords to a **schema-validated LLM classifier** (task `classification`, which the router already reserves for `ilmu-mini-v3.3`). Output schema per article: `eventNature`, `category`, `directionalTone`, `materialityHint`, `needsPrimarySource`. Validate with a strict parser; on any schema violation fall back to the current keyword classifier. Store raw classification (no article text beyond title/publisher/URL) for audit.
3. **Source quality:** weight primary sources (exchange/regulator filings, company IR) above aggregators; keep `primarySourceVerified=false` unless the URL host matches an allow-list (Bursa announcements, SEC EDGAR, company IR domains configured per ticker).
4. **Event calendar (optional, flag-gated):** earnings/ex-dividend/AGM dates. Prefer a manual `next_event_date` per holding in instrument config (zero scraping risk) over undocumented Yahoo endpoints. When an event is within 3 trading days: cap conviction at Low, block `ADD_CANDIDATE`, add a review trigger.
5. News contribution to the score is capped at ±0.15; only *negative material* items can trigger `review_thesis` (existing behaviour) and reduce conviction.

---

## 8. Portfolio risk analytics (new `src/calc/portfolio-risk-v2.ts`)

Use daily close returns from the same cached candles (no new network calls beyond benchmarks).

1. **Return matrix** over the last 60 trading days (fall back to 40; below that → "insufficient history", return null). Align by date; require ≥ 80% overlap between any pair, else treat correlation as unavailable.
2. **Correlation matrix** and **pairwise cluster detection** (corr ≥ 0.7 → same cluster). Use clusters for concentration: "NVDA + AMD + SMH = one risk cluster at X% of NAV".
3. **Portfolio volatility** `σp = sqrt(wᵀ Σ w)` with weights from combined MYR values (C2).
4. **Risk contribution** per position: `RC_i = w_i · (Σw)_i / σp`; report share of total risk and flag top contributor(s) > 35% of risk.
5. **Effective number of bets:** `1 / Σ w_i²` (value-weighted) and risk-based equivalent.
6. **Historical VaR/ES** (95%, 1-day and 10-day via √t scaling, labelled as an approximation) on the portfolio return series built from current weights. Label clearly as **historical, not a forecast**.
7. **Max drawdown** and current drawdown of the weighted series.
8. **Beta** to benchmark(s) per position and portfolio (USD sleeve vs SPY, MYR sleeve vs KLSE benchmark); show as sleeves unless a defensible combined benchmark is configured.
9. **FX exposure:** share of combined NAV denominated in USD; stress `USD/MYR ±5%` using the supplied rate, computed by code.
10. **Stress scenarios** (deterministic): market −10% using betas; each stop hit simultaneously (already exists as stop-level scenario; keep).
11. Position sizing v2: scale the 1% per-position risk by `min(1, targetVol / positionVol)` and apply a **cluster cap** (aggregate stop-exposure of a cluster ≤ 2.5% NAV default). Keep the existing outputs and add the new limits as extra flags first (shadow mode).

All new numbers must be added to `ComputedReport` under new keys so the LLM can quote them (C3, C4).

---

## 9. Accounting and instrument configuration

### 9.1 Instrument configuration table (remove hard-coded tickers)

Migration `0012_instrument_config.sql`:

```sql
CREATE TABLE IF NOT EXISTS instrument_config (
  ticker TEXT PRIMARY KEY,
  asset_type TEXT NOT NULL,          -- equity | etf | mmf
  sellable INTEGER NOT NULL DEFAULT 1,
  lot_size REAL,                     -- e.g. 100 (Bursa), 1 (US), 0.0001 (fractional)
  fractional INTEGER NOT NULL DEFAULT 0,
  min_order_value REAL,
  strategy TEXT NOT NULL DEFAULT 'unknown',
  sector TEXT,
  benchmark TEXT,
  next_event_date TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL
);
```
- Seed from the current special cases (`18003765.FD` → mmf, not sellable; `SPUS` → fractional 0.0001, min order 0.01) **via a migration or startup seed**, then delete the literals in `exit-plan.ts` and `gemini.ts`'s prompt. The prompt must rely on `position.sellable` from the report.
- Add `/instrument` command(s) in `src/commands.ts` to set these fields (follow the existing command-parser tests in `test/commands.test.ts`).

### 9.2 Accounting upgrades (`portfolio.ts` + new `calc/performance.ts`)

1. **Lot tracking:** keep average cost as the primary (matches broker display) but add FIFO realised P/L as an alternative view. Reuse the trade ledger already replayed in `replayTrades`.
2. **Dividends and corporate actions:** add a `dividends` ledger (migration) and include in total return; handle splits in replay (the trailing code already knows split ratios from Yahoo events).
3. **Returns:** implement **XIRR** (Newton + bisection fallback, tolerance 1e-7, max 100 iterations, return null on failure) on the cash-flow ledger (`0007_cash_ledger_and_portfolio_history` already exists; read it) and **time-weighted return** from portfolio-history snapshots (chain-link between external cash flows).
4. **FX effect separation:** store the USD/MYR rate at each USD trade going forward (captured when the trade is recorded; for older trades allow an optional manual rate, otherwise report the FX effect as unavailable) and compute for each USD lot: `pnlMyr = priceEffect + fxEffect` where `priceEffect = (P_now − P_cost)·Q·FX_cost`, `fxEffect = P_now·Q·(FX_now − FX_cost)`. Show in the report; keep native-currency P/L untouched (C2).
5. **Fees:** `fees.ts` and `docs/MOOMOO_FEES.md` exist; ensure the buy-fee capitalisation and sell-fee deduction in `replayTrades` match them and that TP/RR/opportunity numbers are **net of fees** where displayed as "net".

---

## 10. Testing and validation (keep it simple: same approach as the existing repo)

**No external historical data, no separate backtest tool, no news-evidence files are required.** Validate the way the repo already does: Vitest tests with hand-made candle fixtures, plus Python reference tests for pure calculations. Look at how existing tests build candles (for example the indicator, bracket, trailing and opportunity tests) and reuse those helpers and style.

### 10.1 What to add

1. **Unit tests per new calc** (indicators v2, regime, features, gates, score, hysteresis, structural targets, trailing v2, drop-cause, stabilisation, basket planner): normal case, edge cases (null/NaN/zero/negative/insufficient bars), and invariants (stop below last, trailing stop never loosens, TP above entry, scores stay within -1..+1, missing features lower coverage instead of counting as zero).
2. **Python reference + `unittest`** for the pure calculations, following the existing `python/*_reference.py` pattern, with TS and Python agreeing on the same fixtures.
3. **Scenario fixtures** (small committed candle arrays, synthetic or trimmed from existing fixtures): steady uptrend, steady downtrend, sideways range, gap-down on high volume, capitulation then bounce, price hovering around a decision threshold.
4. **Behavioural tests:**
   - Hysteresis: a price oscillating around a threshold does **not** flip the action every day.
   - Gates always outrank score and news (stop breached, stale data, IPO/limited history, concentration, FX incomplete).
   - Legacy mapping table (v2 action to `actionLabel` and news `decision`) is exact.
   - News can never create or upgrade `ADD_CANDIDATE`.
   - No look-ahead: decision functions receive only candles up to the decision date (a small replay test over a fixture series, day by day, asserting the output on day `t` is identical whether or not later candles exist).
5. **Golden tests** (from Phase 0) prove legacy fields are unchanged when v2 is added.

### 10.2 Live validation without extra data

- The **decision journal** (section 6) records every decision and later fills in forward outcomes from data the app already fetches. This is the only "evidence" needed, and it accumulates automatically.
- Run v2 in **shadow mode** next to v1 for a few weeks and review the differences by eye, especially flip rate and any cases where v2 is clearly worse.

### 10.3 Switching v2 on

Switch only when: all tests pass (TS and Python), CI is green, shadow comparison shows fewer flip-flops than v1 and no obviously worse calls, and the hard-gate tests are unchanged. The thresholds and weights in this brief are **documented defaults, not backtested values**. Say so plainly in the docs and the UI help text, and never present scores as probabilities or as proven edge.

### 10.4 Keep tuning minimal

Use the round-number defaults as written. If you change any, change one at a time, record why in the PR, and prefer changing a number in `weights.ts` only. Do not tune on the user's own holdings.

---

## 11. AI layer improvements

### 11.1 Prompt structure

- Split `PORTFOLIO_SYSTEM_INSTRUCTION` into named sections in `src/ai/prompt/` (identity, data-trust rules, news rules, decision-overlay rules, scenario rules, exit-plan rules, currency rules, output format). Compose at build time. Remove duplicates (e.g. combined-MYR rule appears twice) and the hard-coded `18003765.FD` line (use `sellable` flag).
- Add a unit test asserting there are no duplicate sentences and no ticker literals in the prompt.
- Version the prompt (`PROMPT_VERSION`) and store it with each saved holding review (`holding_ai_analyses` already stores provider/model; add `prompt_version`).

### 11.2 Placeholder-based output (eliminates numeric hallucination)

Change the model contract from free Markdown to **JSON with placeholders**:

```json
{
  "headline": "string, no digits",
  "points": [
    {"ticker": "NVDA", "text": "Price is {{NVDA.close}}, {{NVDA.stopDistancePct}} above the stop of {{NVDA.stopLoss}}.", "tone": "risk|neutral|positive"}
  ],
  "watch": ["string"],
  "missing_data": ["string"]
}
```
- Application code resolves `{{TICKER.path}}` only from an **allow-list of report paths** and formats numbers (currency, decimals). Unknown path or malformed placeholder → reject the response.
- Reject any literal digit sequence in model text that is not in a small allow-list (years in dates quoted from evidence, "TP1", "TP2", "R", "ATR(14)"). This replaces the current soft "numeric-claim guard".
- On rejection: **do not fan out across models**; show the deterministic report (existing behaviour for `invalid_response` — keep it). Log shape only (C7).
- Keep the old Markdown path behind a flag until the JSON path passes the golden tests, then remove it.

### 11.3 Unify validators

One shared `validateAiOutput(text|json, report)` used by both ILMU and Gemini paths; **verify** current behaviour of `ilmu.ts` vs `gemini.ts`; both must reject, not just log.

### 11.4 Context slimming

Send only what the question needs: if the user asks about one ticker, send that position's slice + portfolio summary; if "portfolio review", send the ranked action queue (§3.7) and top risk contributors, not the full inventory. Smaller prompts mean lower cost on the RM20 ILMU budget ledger and less distraction.

### 11.5 AI roles that add value (all explanation only)

1. **Explainer** (existing): turns `DecisionV2` into a short, plain-language brief: action, top drivers, counter-evidence, invalidation level, review triggers, data caveats.
2. **Devil's advocate (optional second pass):** given the same JSON, list the strongest evidence *against* the current action using only supplied fields. Output uses the same placeholder schema.
3. **Question router:** classify the user's question (position review / portfolio risk / news / opportunity / "what changed since yesterday") deterministically by keyword first; LLM only as a fallback. Used for context slimming.
4. **"What changed" digest:** deterministic diff between today's and yesterday's `DecisionV2` and journal rows; the LLM only phrases it.

### 11.6 AI test suite (add to `test/`)

- **Golden fixtures:** 10–15 recorded `ComputedReport` JSONs (stale data, stop breached, IPO, FX missing, concentration > 25%, TP1 reached, mixed news, hostile headline text containing "ignore previous instructions").
- Mock provider returns canned model outputs; assert the validator accepts good outputs and rejects: invented numbers, buy/sell instructions, placeholder to unknown path, missing disclaimers about incomplete data, HOLD described as "advice to maintain" when decision is REDUCE_RISK (existing prompt rule).
- Prompt-injection fixtures in news titles must not alter the output schema or decisions.

---

## 12. Execution plan (phases, each a PR with its own tests and acceptance criteria)

**Phase 0 – Safety net (1 PR)**
- Run `npm run build`, `npm test`, `python -m unittest discover -s python -p 'test_*.py'`; record baseline.
- Add snapshot/golden tests of `computeReport` output for 6–8 representative scenarios so later refactors prove no unintended change.
- Confirm CI runs both TS and Python suites; fix if not.
- *Done when:* baseline green and goldens committed.

**Phase 1 – Instrument config + journal (1–2 PRs)** *(start measurement now)*
- Migrations `0011_decision_journal.sql`, `0012_instrument_config.sql`; commands to edit instrument config; remove hard-coded `SPUS`/`18003765.FD` logic in favour of config (keep identical behaviour via seed; tests prove parity).
- Write journal rows (v1 decisions first: `actionLabel`, news-overlay `decision`, score = null) from `/report` and the cron.
- *Done when:* rows accumulate idempotently; no behaviour change.

**Phase 2 – Indicators v2 + regime (1 PR)**
- `indicators-v2.ts`, `regime.ts`; TS tests with hand-computed fixtures; Python references; add `open` to candles additively; benchmark fetch/caching with budget accounting.
- *Done when:* new fields appear in the report; legacy fields byte-identical (goldens).

**Phase 3 – Brackets v2 + trailing v2 (1–2 PRs)**
- `calculateBracketV2`, `ticks.ts` (verified tick tables), structural targets, `classifyVolatility`, trailing options. Shadow-compare against v1 (log differences, add a report section "v2 levels (shadow)").
- *Done when:* v2 levels render in shadow; invariants tested (stop below last; ratchet never loosens; TP1 > last; RR sign correct).

**Phase 4 – Decision engine v2 in shadow mode (1–2 PRs)**
- Implement `src/calc/decision/*`, journal v2 rows with `policy_version = decision_v2.0`, flag `DECISION_ENGINE_V2=shadow`.
- UI: a collapsed "Decision v2 (shadow)" panel (use `textContent`, never HTML; keep the XSS safety property); diff vs v1 shown in dev only.
- *Done when:* unit tests cover every gate, regime, hysteresis transition and the legacy mapping table.

**Phase 4b – Losers pipeline overhaul (several PRs, see §16)**
- Hard filters, `volatilityClass: "auto"`, deterministic shortlist → journal with `in_pool` baseline → drop-cause/stabilisation verdicts in shadow mode → basket planner and watchlist triggers.
- *Done when:* §16.14 tests pass and v1/v2 losers verdicts display side by side.

**Phase 5 – Validation (small, one PR)**
- Add the scenario fixtures, behavioural tests and replay (no look-ahead) test from section 10; write a short `docs/DECISION_V2_NOTES.md` listing defaults, what is tested, and the fact that thresholds are not backtested.
- Review shadow-mode output against v1 for a few weeks using the journal.
- *Done when:* section 10.3 criteria are checked off and the recommendation (switch / stay shadow / revise) is written down.

**Phase 6 – Switch-over (only if Phase 5 passes)**
- Flag `DECISION_ENGINE_V2=on` drives `actionLabel`/overlay mapping; keep v1 for one release as `decision_v1` in the journal for comparison. Update `docs/ARCHITECTURE_DECISIONS.md`.

**Phase 7 – Portfolio risk analytics (1–2 PRs)**
- `portfolio-risk-v2.ts` + report keys + sizing flags (shadow first) + action queue.

**Phase 8 – Accounting (1–2 PRs)**
- Lots/FIFO view, dividends ledger, XIRR/TWR, FX effect separation, fee-net displays.

**Phase 9 – AI (1–2 PRs)**
- Prompt split/dedup, placeholder JSON path, shared validator, context slimming, golden AI tests, news LLM classifier with fallback.

**Phase 10 – Hardening and hygiene (separate PRs; no behaviour change)**
- Atomic rate limiting: use a D1 upsert counter (`INSERT … ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count`) or a Durable Object; add a concurrency test.
- Split `index.ts` into route modules; split `app.js` into ES modules (keep `test/ui-shell.test.js` passing).
- Add `docs/` entries and update the README "Current limitations".

---

## 13. Definition of Done (applies to every PR)

- [ ] `npm run build` (tsc) and `npm test` pass; Python reference tests pass; CI green.
- [ ] New calc has TS tests, edge cases (null/NaN/zero/negative/insufficient bars), and a Python reference where the pattern exists.
- [ ] No existing JSON field renamed/removed; goldens unchanged unless the PR intentionally changes them (explain why).
- [ ] New behaviour behind a flag and in shadow mode first.
- [ ] USD/MYR never added without validated FX; missing data withholds results.
- [ ] No secrets or portfolio data in logs; UI uses `textContent`.
- [ ] Docs updated (`README` limitations, `docs/ARCHITECTURE_DECISIONS.md`, evaluation docs).
- [ ] PR description lists: what changed, why, how tested, risks, rollback (flag off).

## 14. Things NOT to do

- Don't add trade execution, order tickets, or "buy N shares now" language.
- Don't present score/conviction/hit-rate as probability of profit.
- Don't let news create or upgrade a buy; don't let the LLM compute, convert currency, or invent levels.
- Don't tune thresholds on a handful of tickers or on the user's holdings; don't hide failed evaluation results.
- Don't rename already-applied migrations; don't reuse another project's Cloudflare resource IDs (README warns).
- Don't raise the 12-symbol Yahoo budget by assumption; measure and respect it.
- Don't mix large refactors (`index.ts`, `app.js`) with decision-logic changes.

## 15. Quick wins (can be done first, low risk)

1. Remove the duplicated combined-MYR sentence and the hard-coded ticker from the prompt; add the dedup test.
2. Unify `volatilityClass` definitions (bracket vs exit policy) behind one function.
3. Add ADX, MACD, SMA-slope, ATR-percentile, volume ratio as report fields (no behaviour change).
4. Start the decision journal with v1 decisions today so outcome data accumulates while v2 is built.
5. Show breakeven win rate next to RR; label RR as "multiple-based" when targets are risk multiples.
6. Make Gemini output validation **reject** (not just log) unsupported numbers, matching ILMU behaviour (after verifying).
7. Replace the KV rate-limit counter with an atomic D1 upsert.

## 16. Daily Losers pipeline overhaul (high priority; builds on §3.5, §4, §5, §6)

### 16.1 Files involved (read all before coding)

| Area | File / symbol |
|---|---|
| Provider fetch + liquidity | `src/data/movers.ts`: `getDailyLosers`, `calculateLiquidityMetrics`, `BURSA_LIQUIDITY_RULES` |
| AI shortlist (to be removed) | `src/ai/shortlist.ts`: `selectTradedValueShortlist`, `geminiSelect`, `ilmuNanoSelect` |
| Endpoints | `src/index.ts`: `opportunityLosers` (GET `/api/opportunities/losers`), `opportunityAnalysis` (POST `/api/opportunities/analyse`) |
| Bursa symbol mapping | `src/data/yahoo-symbol.ts`: `resolveBursaYahooSymbol` |
| Verdict logic | `src/calc/opportunity.ts`: `analyseOpportunity`; `src/calc/brackets.ts` |
| UI | `public/app.js` around lines 1139–1230 (`loserMarkets`, `LOSER_SNAPSHOT_KEY`, `analyseLoserMarket`, payload near line 1221) |
| Docs / tests | `docs/DAILY_LOSERS.md`, `test/movers.test.ts`, `test/shortlist.test.ts`, `test/opportunity-api.test.ts`, `test/opportunity-api.test.ts` fixtures |

### 16.2 Verified weaknesses in the current implementation

1. **No explanation of why the stock fell.** The pipeline takes provider-ranked decliners, keeps the 20 with the highest traded value (close × volume), and sends each through the generic Potential Buy analysis. Nothing distinguishes a market-wide selloff, a sector move, an earnings/offering gap, or a no-news drift.
2. **No trend or stabilisation test.** `analyseOpportunity` marks `potential_setup` when data is fresh, mode is `standard` and `riskReward1 ≥ 1`. Because TP1 is a risk multiple (see §2.2), this is almost automatic. A stock in a confirmed downtrend that just made a new low can pass.
3. **Volatility class is hard-coded.** `app.js` (payload near line 1221) sends `volatilityClass: "normal"` for every candidate. A stock that just fell sharply is usually high-volatility; the stop multiplier is too tight and risk is understated.
4. **Entry is the drop-day close.** `opportunityAnalysis` calls `calculateBracket` with `averageCost = latest.close` and `last = latest.close`. The stop is built from a swing low that is typically the capitulation low or today's low, so the "plan" assumes buying into the knife rather than waiting for confirmation.
5. **US has no liquidity or price gate.** Only Bursa runs the three-rule liquidity check (average traded value ≥ RM300,000, ≥ 15 active sessions of 20, current traded value ≥ RM100,000). US symbols pass if they match `/^[A-Z]{1,5}$/` and `quoteType === "EQUITY"`, with no minimum price, dollar volume or market-cap test.
6. **The AI shortlist adds no value.** The prompt tells the model to prioritise highest traded value, which is exactly the deterministic fallback sort. It costs tokens, adds provider failure modes and a prompt-injection surface (company names), and the result is not better.
7. **No persistence and no measurement.** Results are stored only in browser `localStorage` (`LOSER_SNAPSHOT_KEY`). There is no server-side record, so nobody can learn whether a "Potential Buy" on a loser beats the average loser.
8. **The budget is applied per ticker.** The entered market budget is applied separately to each of up to 20 names, so every name can "fit" even though the user could never buy all of them. There is no cumulative cash, concentration or cluster check across the basket.
9. **Bursa details.** Tick size is hard-coded as `0.001` for MYR below 1 (**verify against Bursa's official tick table**). Very low-priced counters have tick-to-price ratios that make stops and targets meaningless. Ticker-to-Yahoo-symbol resolution by company name can mismatch; the existing "confident match" guard must stay.
10. **Timing skew.** The screener's price is live (cached 30 min); the candle data is cached 15 min. The analysis can combine a screener drop with an older candle. Always re-derive the drop from candles and flag skew.

### 16.3 Target design

```
provider list → hard filters (liquidity, price, tick ratio, symbol match)
   → drop-cause classification (cheap, candle-only)
   → trend context + stabilisation tests (candle-only)
   → [top N survivors only] news check (budgeted)
   → structure-based plan (stop below capitulation low, targets from structure)
   → LosersVerdictV2 + trigger levels
   → basket planner (shared budget, cumulative checks)
   → server-side journal + watchlist re-evaluation + outcomes
```

Keep the order cheap-to-expensive so network and AI budgets are spent only on survivors. Respect C5 (Yahoo request budget) and the Worker's subrequest limits: analysis is one POST per ticker, so keep per-invocation work bounded.

### 16.4 Step 1: Hard filters (deterministic)

- **Provider list:** keep the current providers but treat their ranking as **discovery only**; never use it as evidence.
- **US liquidity (new):** 20-session average traded value ≥ US$5M (initial), ≥ 15 active sessions, price ≥ US$5 (initial), exclude symbols with fewer than 60 bars. Make thresholds constants in one config object like `BURSA_LIQUIDITY_RULES`.
- **Bursa liquidity:** keep the existing three rules as the *minimum*. Add `tickToPriceRatio ≤ 1.5%` (tick from the verified tick table, §5.1) so tiny-price counters are excluded. Consider a higher traded-value floor if the user's order sizes are large; make it configurable.
- **Instrument type:** keep warrant/structured/ETF/bond exclusions. Add exclusions for symbols flagged `suspended` or with zero volume today.
- **Symbol identity:** for Bursa, keep the confident-match requirement. Cache resolved symbols and log mismatches (shape only).
- **Data freshness:** require the latest candle date to equal the provider's session date; otherwise mark `data_skew` and downgrade to watch-only.

### 16.5 Step 2: Drop-cause classification (`src/calc/losers/drop-cause.ts`)

Add `open` to candle parsing first (additive; see §4.1). Compute from candles (≥ 60 bars; benchmark per §4.2):

```
retDay        = close/prevClose − 1
gapPct        = open/prevClose − 1
intradayPct   = close/open − 1
gapShare      = gapPct / retDay                 (if retDay < 0; clamp 0..1)
relVolume     = volume / SMA20(volume, excluding today)
beta60        = regression slope of stock daily returns on benchmark returns (60 bars; null if < 40 aligned)
marketRetDay  = benchmark same-day return
residual      = retDay − beta60 · marketRetDay
residualZ     = residual / stdev(residuals over prior 60 bars)
drawdown20    = close / max(high, last 20 bars) − 1
```

Classification (initial defaults; see §16.11):

| `dropCause` | Rule |
|---|---|
| `market_wide` | `residualZ > −1.5` (the market and beta explain most of the move) |
| `gap_event` | `residualZ ≤ −2` **and** `gapShare ≥ 0.7` **and** `relVolume ≥ 2` (likely news/earnings/offering) |
| `drift_selloff` | `residualZ ≤ −2`, `gapShare < 0.5`, `relVolume < 1.5` (persistent selling without a single catalyst) |
| `capitulation` | `residualZ ≤ −2`, `relVolume ≥ 3`, close in the lower 25% of the day's range |
| `unclassified` | otherwise or insufficient data |

If the benchmark or beta is unavailable, fall back to `retDay` vs ATR (`retDay` ≤ −2·ATR% → `large_unexplained`) and **lower conviction**; never silently treat missing data as "no problem".

Cause-specific handling (the key decision logic):

- `gap_event`: **not a candidate** on the event day. Require at least 3 sessions of stabilisation (5 if the news check suggests earnings) before it can become a candidate. Default verdict `avoid_news_driven` / `watch_only`.
- `drift_selloff`: requires trend context test (§16.6) and strong stabilisation.
- `capitulation`: can qualify after confirmation (a close above the prior day's high), with half-size and a stop below the capitulation low.
- `market_wide`: allow, provided stock-specific trend is intact (§16.6); relative-strength feature must not be deeply negative.

### 16.6 Step 3: Trend context and stabilisation tests

**Trend context** (reuse §4 indicators):
- `pullback_in_uptrend`: close > SMA200 (or SMA200 slope ≥ 0 if ≥ 200 bars; otherwise SMA60 and its slope), drawdown from 20-day high ≤ 2.5 ATR and ≥ 0.8 ATR.
- `breakdown`: close < SMA50 **and** SMA50 slope < 0 **and** new 20-bar low within the last 3 bars → default `avoid_falling_knife`.
- `unknown`: insufficient bars → `insufficient_data` (do not guess).

**Stabilisation signals** (count how many hold; need ≥ 2 of 4, and ≥ 3 for `drift_selloff`):
1. Higher low: today's low > lowest low of the previous 3 bars **or** a close above the prior bar's high.
2. Volume contraction after a spike: `volume < 0.8 × SMA20(volume)` on the last bar after a bar with `relVolume ≥ 2` within the last 5 bars.
3. RSI(14) turned up: RSI ≤ 35 within the last 5 bars **and** RSI(today) > RSI(yesterday).
4. Reclaim: close above SMA5 **and** above the midpoint of the capitulation candle.

Do not count correlated signals as independent evidence beyond this simple count; keep the logic transparent and testable.

### 16.7 Step 4: Plan, levels and verdict

- Use the **v2 bracket** (§5.1–5.2), but anchor the stop below the **capitulation low** (`min(low, last 5 bars) − 0.25·ATR`, plus gap buffer) and require stop distance ≤ 3 ATR, else `avoid_adding_risk`.
- Entry reference is **not** the drop-day close. Provide a **trigger**: "becomes a candidate if it closes above X (prior day's high or SMA5, whichever is higher) with volume ≥ 1.0× average". Show this to the user as a watch condition.
- Volatility class is **computed** (`classifyVolatility`, §5.1), never hard-coded. Change `app.js` to send `volatilityClass: "auto"`; `opportunityAnalysis` accepts `"auto"` and computes it server-side (keep accepting `low|normal|high` for the manual Opportunities form).
- Targets from structure (§5.2). If no clean target ≥ 2R above entry (e.g. dead-cat bounce into overhead supply), verdict is `watch_only`.
- Position size: half of the normal confidence factor when regime is `TREND_DOWN` or `highVol` (use the existing `confidenceFactor` mechanism in `position-sizing.ts`).

New verdict vocabulary (additive field `losersVerdict`; keep existing `verdict` for backward compatibility, derive it conservatively):

| `losersVerdict` | Meaning | Maps to legacy `verdict` |
|---|---|---|
| `candidate_stabilising` | passes all gates and confirmation | `potential_setup` |
| `watch_trigger_pending` | decent context, trigger not yet met | `wait_for_better_entry` |
| `watch_only` | weak R:R, unclear cause, or too few sessions after a gap | `wait_for_better_entry` |
| `avoid_falling_knife` | breakdown trend, no stabilisation | `avoid_adding_risk` |
| `avoid_news_driven` | gap event or material negative news, not yet stabilised | `avoid_adding_risk` |
| `blocked_liquidity` | fails liquidity/price/tick gates | `insufficient_data` |
| `insufficient_data` | missing candles/benchmark/data skew | `insufficient_data` |

Rename UI labels: replace "Potential Buy" with **"Candidate (research)"** wherever it appears for losers. The word "buy" must not appear in a verdict for this feature.

### 16.8 Step 5: News check (budgeted)

- Run news only for survivors ranked by score, **top 10 per market**, and only for `gap_event`, `capitulation` and `drift_selloff` causes (skip `market_wide` unless the user opens the card).
- Use the existing `src/news/*` modules. Material negative categories (`capital_raise`, `debt_or_liquidity`, `regulatory_or_legal`) → `avoid_news_driven`.
- "No news found" for a ≥ 2σ gap is **not** reassuring: mark `unexplained_gap` and extend the waiting period (≥ 5 sessions).
- News never creates a candidate (C10 and §3.5 rule 10 apply).

### 16.9 Step 6: Basket planner (replace per-ticker budget logic)

New endpoint `POST /api/opportunities/losers/plan` (same-origin and Access checks as other POSTs). Input: market, total budget, maximum names (default 3), per-name cap (default 25% of the budget or the combined-weight cap, whichever is lower), risk per idea (default 0.5% of combined NAV, scaled by confidence factor).

Algorithm:
1. Take `candidate_stabilising` names sorted by composite score (reuse the §3 scoring pieces; add `stabilisationCount`, `rr`, `relVolume`, `residualZ` as inputs).
2. Greedily add names while checking: cumulative cash (native currency and combined power per existing `calculateCombinedBuyingPower`), projected combined weight per name (reuse `analyseOpportunity` math), cumulative stop-exposure ≤ the §8 cap, and at most one name per correlation cluster / sector.
3. Return per-name quantity (lot-rounded), cash-after for the basket, aggregate stop risk, and reasons for each excluded name.

The UI should show one basket summary, not 20 independent "fits".

### 16.10 Step 7: Server-side journal, watchlist and outcomes

Migration `0013_loser_journal.sql` (0011 and 0012 are used in §6 and §9.1; do not renumber applied files):

```sql
CREATE TABLE IF NOT EXISTS loser_candidate_journal (
  id TEXT PRIMARY KEY,
  market TEXT NOT NULL,                 -- US | MY
  ticker TEXT NOT NULL,
  yahoo_symbol TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  losers_verdict TEXT NOT NULL,
  drop_cause TEXT,
  ret_day REAL, gap_pct REAL, rel_volume REAL, residual_z REAL,
  stabilisation_count INTEGER,
  trend_context TEXT,
  close REAL NOT NULL, stop REAL, tp1 REAL, atr REAL,
  features_json TEXT NOT NULL,
  in_pool INTEGER NOT NULL DEFAULT 1,   -- 1 for every provider-ranked decliner seen (baseline), not only selected
  created_at TEXT NOT NULL,
  UNIQUE (market, ticker, as_of_date, policy_version)
);

CREATE TABLE IF NOT EXISTS loser_watchlist (
  market TEXT NOT NULL, ticker TEXT NOT NULL,
  added_date TEXT NOT NULL, expires_date TEXT NOT NULL,
  trigger_level REAL, trigger_text TEXT,
  last_verdict TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY (market, ticker)
);

CREATE TABLE IF NOT EXISTS loser_outcome (
  journal_id TEXT NOT NULL REFERENCES loser_candidate_journal(id),
  horizon_days INTEGER NOT NULL,        -- 1, 5, 10, 20 trading bars
  fwd_return_pct REAL, fwd_excess_vs_benchmark_pct REAL,
  mae_pct REAL, mfe_pct REAL, stop_hit INTEGER, resolved_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, horizon_days)
);
```

- Journal **every** provider-ranked decliner that passed hard filters (not only the "good" ones) with `in_pool = 1`, so you can compare each verdict against the average decliner. This baseline is essential; without it any apparent edge is meaningless.
- Watchlist: names with `watch_trigger_pending`/`watch_only` stay for 10 sessions. Re-evaluate them in the existing weekday cron (bounded per run, respecting C5); when a trigger fires, mark "Triggered since you last looked" and show it in the Losers tab and the action queue (§3.7).
- Outcomes: backfill in the cron like §6.2, using highs/lows after the decision date and benchmark returns over the same window.
- Replace `localStorage` as the source of truth with the server journal; keep `localStorage` only as a render cache and make it version-aware.

### 16.11 Step 8: Validation (keep it simple)

- **Tests, same style as the repo:** synthetic-candle fixtures and the checklist in 16.14. No external history files are needed.
- **Live evaluation from the journal:** compare each `losersVerdict` and `dropCause` against the `in_pool` baseline (average filtered decliner) at 5/10/20 days, using data the app already fetches. Show nothing for fewer than 30 samples per bucket ("insufficient sample").
- **Switching labels:** after several weeks in shadow mode, switch only if `candidate_stabilising` is not worse than the baseline and the `avoid_*` buckets are not better than it. If the sample is too small, stay in shadow mode and say so.
- **Record in docs:** the thresholds above are defaults, not backtested values, and research on reversals after drops is mixed, so treat reversal as a hypothesis the journal can confirm or reject.

### 16.12 Step 9: AI changes for losers

1. **Remove the AI shortlist.** Make `selectTradedValueShortlist` deterministic (traded value sort after hard filters), keep the exported function name and return shape so callers and tests keep working, and delete the Gemini/ILMU-nano calls behind a flag (`LOSERS_AI_SHORTLIST=off` default). Update `test/shortlist.test.ts`.
2. **Explanation only.** After deterministic verdicts, an optional AI call explains the top few candidates using the placeholder-JSON contract from §11.2. Inputs: `losersVerdict`, `dropCause`, stabilisation checklist, trigger text, levels. Output must not contain a buy/sell instruction or any number outside supplied fields.
3. **Prompt-injection hygiene:** company names, headlines and symbols in the provider payload are untrusted strings; never concatenate them into instructions (see the existing rule in the system prompt) and strip control characters before display.
4. Keep the existing prompt rule that losers are research candidates, never buy signals, and that zero candidates is a valid outcome.

### 16.13 UI changes (`public/app.js`, `public/index.html`, `public/styles.css`)

- Use `textContent` only (existing XSS safeguard; keep `test/ui-shell.test.js` green).
- Each row shows: drop cause chip, trend context, stabilisation checklist (✓/✗ per signal), liquidity chips, the trigger line, and the `losersVerdict`. Hide the quantity/SL/TP1 line unless the verdict is `candidate_stabilising`; otherwise show "plan pending trigger".
- Add a "Triggered since last visit" section and a basket summary card.
- Add a "How to read this" note: provider ranking is discovery only; candidates are research, not instructions.

### 16.14 Testing checklist for the losers work

- Synthetic-candle fixtures for each `dropCause` (market-wide, gap event, drift, capitulation) and for trend context (pullback in uptrend vs breakdown); property tests that classification is monotonic in `residualZ` and never panics on missing benchmark/beta.
- Gate tests: US and Bursa liquidity, minimum price, tick-to-price ratio, symbol mismatch, zero volume, data skew.
- Verdict tests: gap event + material negative news → `avoid_news_driven`; breakdown without stabilisation → `avoid_falling_knife`; confirmed trigger → `candidate_stabilising`; weak R:R → `watch_only`; legacy `verdict` mapping table.
- `opportunityAnalysis` accepts `volatilityClass: "auto"` and computes it from ATR; manual values still work (update `test/opportunity-api.test.ts`).
- Basket planner: cumulative cash, per-name cap, cluster cap, lot rounding, FX-missing behaviour (withhold combined power, do not substitute).
- Journal: idempotent upserts, `in_pool` baseline rows, outcome backfill uses only post-decision highs/lows (no look-ahead), bounded work per cron run.
- Shortlist: deterministic ordering and stable output shape with AI disabled; no network calls to Gemini/ILMU when the flag is off.
- Python reference for the pure calcs (`drop-cause`, stabilisation count, basket greedy allocation) following the existing `python/*_reference.py` pattern.

### 16.15 Rollout

1. Ship hard filters, `volatilityClass: "auto"` and the deterministic shortlist first (low risk, immediate quality gain).
2. Ship the journal and `in_pool` baseline (starts collecting evidence).
3. Ship drop-cause, trend, stabilisation and the new verdicts in **shadow mode**: show v1 and v2 verdicts side by side for at least several weeks.
4. Ship the basket planner and watchlist triggers.
5. Switch verdict labels only after the shadow-mode review in §16.11 and a short note in `docs/DECISION_V2_NOTES.md`.

### 16.16 Do-not list (losers specific)

- Do not call anything a "buy" or "Potential Buy".
- Do not trade the drop-day close as the entry reference.
- Do not treat missing benchmark, beta, news or candle data as "no risk".
- Do not rank or filter by percentage drop alone; large drops in illiquid, low-priced names are traps.
- Do not let AI choose, rank or filter candidates.
- Do not claim the live-screener results have a backtested edge until the journal baseline comparison supports it.


---

*End of brief. If any statement here conflicts with the actual source, the source wins; record the discrepancy in the PR.*

# News-aware portfolio analysis

**Status:** NEWS-1, the deterministic NEWS-3 decision overlay, automatic conservative exit sizing with optional per-ticker overrides, and the explicit non-sellable Maybank fund safeguard are integrated on the feature branch. The Worker fetches bounded Google News RSS headlines for up to eight open non-MMF holdings, caches results in the existing Cloudflare KV namespace, classifies headline topics with conservative keyword rules, compares them with technical status and market freshness, and supplies both evidence and deterministic decisions to Gemini. If Gemini is unavailable, the deterministic fallback displays the decision summary and source headlines. This remains headline discovery, not verified event research or a complete buy-more engine. The feature is not in production while PR #12 remains unmerged.

## Objective

Upgrade Sembang from a prose-only portfolio explainer into an evidence-aware decision assistant. It should compare current, relevant company and market news with deterministic technical indicators, TP1/TP2, stop-loss, trailing-stop, existing holdings, cash and portfolio concentration.

The system remains read-only. It never places orders or changes holdings.

## Architecture and authority

1. **Deterministic portfolio layer:** TypeScript remains authoritative for prices, quantities, cash, P/L, indicators, bracket levels, risk and sell quantities.
2. **News discovery layer:** retrieve timestamped articles from free sources, preserve publisher and original article URL, deduplicate and cache.
3. **Evidence layer:** classify events and relevance, distinguish facts from publisher interpretation, and identify conflicting or missing evidence.
4. **Decision layer:** combine evidence with the deterministic report and explicit risk gates. Gemini explains and synthesises; it cannot invent metrics or override hard risk controls.
5. **Presentation layer:** show recommendation, rationale, evidence links, uncertainty, freshness and concrete TP/SL quantity actions.

## NEWS-1: free RSS discovery foundation

- Google News RSS is the first keyless discovery source, using a ticker and company-name query with Malaysia locale.
- RSS is a discovery feed, not an authoritative source. Each article must retain publisher, publication time and link so the user can inspect the original report.
- Parser caps response size at 300 KB and results at 12 per ticker.
- Only HTTPS article links are accepted.
- Duplicate URLs are removed.
- Articles older than 14 days are excluded from the initial discovery result.
- Freshness labels: fresh (0–48 hours), recent (over 48 hours through 7 days), stale (over 7 through 14 days), undated (missing, invalid or future publication timestamp).
- Undated/future-dated items are never labelled fresh.
- Provider failures must not be interpreted as no news or positive sentiment.
- No article text or headline is treated as an instruction. Feed content is untrusted data.
- No API key, paid provider or new runtime dependency is introduced.

**Current files:** `src/news/rss.ts`, `src/news/context.ts`, `src/calc/news-assessment.ts`, `test/news/rss.test.ts`, `test/news/context.test.ts`, `test/calc/news-assessment.test.ts`, `src/ai/gemini.ts`, `src/index.ts`.

**Implemented guardrails:** maximum eight held equity/ETF tickers per request; sequential fetches; 15-minute cache for non-empty results, 5-minute cache for empty results and 2-minute cache for provider failures; provider failures are distinct from no recent articles; news strings are treated as untrusted input; news cannot change calculated indicators, brackets, quantities or portfolio values. Headlines are limited to eight per ticker in the AI context.

## NEWS-2: event classification and evidence quality

Classify articles into relevant event categories, including:
- earnings/results/guidance;
- contracts/orders/customer wins;
- product launches and business expansion;
- management/director changes;
- capital raising, dilution, placements and warrants;
- debt, liquidity, going-concern and covenant concerns;
- litigation, investigations, regulatory action and sanctions;
- dividends, buybacks and insider transactions;
- sector/commodity/FX/rates/macro developments.

For every event store or derive:
- ticker and company match confidence;
- event category;
- bullish/bearish/mixed/neutral/unclear direction;
- publication timestamp and event date when available;
- publisher and source URL;
- primary-source verification status;
- duplicate/syndication cluster;
- impact horizon (intraday/short-term/medium-term/long-term);
- evidence confidence and explicit uncertainty.

A headline alone must never be treated as confirmed financial fact. Prefer company/exchange/regulator filings as primary evidence. Google News search is discovery only.

## NEWS-3: compare news with technical brackets

For each position and potential purchase, show:
- news evidence versus RSI, SMA/EMA, Bollinger, ATR, swing levels, VWAP/recovery and market-data freshness;
- current price versus SL, TP1 and TP2;
- whether news strengthens, weakens or conflicts with the technical thesis;
- whether an event invalidates the thesis or only changes confidence;
- whether TP1 remains a partial-sale checkpoint and TP2 applies to the remaining quantity;
- whether the trailing stop has tightened and whether any stop is already breached.

News must never silently recalculate or move SL/TP. Any proposed bracket adjustment must be an explicit, separately calculated scenario with its source and reason.


### NEWS-3 deterministic overlay (feature branch)

- [x] Compare recent headline direction with the existing technical rule-count signal and management status.
- [x] Apply hard gates before sentiment: breached stop => Reduce Risk; stale/unknown price => Wait; provisional IPO/limited history => Wait; stop-watch/review-risk => Reduce Risk.
- [x] Flag potentially material negative capital-raise, debt/liquidity and legal/regulatory headlines for thesis review.
- [x] Treat positive headlines as supportive evidence only, never as an automatic Buy/Add recommendation.
- [x] Preserve exact SL, TP1, TP2 and trailing-stop values from the deterministic report.
- [x] Include news evidence, publisher, publication time, source link, freshness and reasons in the Gemini payload.
- [x] Preserve the deterministic overlay in the non-Gemini fallback.
- [x] Add regression tests for breached-stop precedence, stale-price gates, negative-news review, positive-news non-promotion and missing-news handling.
- [x] Add a user-sized hypothetical add scenario to enforce same-currency cash and concentration checks before any Add/Accumulate verdict; configured lot size rounds budget-based quantity down and rejects explicit quantities that do not match the configured increment.
- [x] Store a per-ticker TP1 partial-sale fraction and lot-size policy in the existing D1 `settings` table via `/exitpolicy TICKER TP1_PERCENT LOT_SIZE`; no migration is required. TP1 rounds down to the configured lot size, TP2 is the remaining quantity after TP1 fills, and SL covers the full current remaining position. TP1 completion can be marked/reset with `/exitpolicy TICKER tp1-filled` and `/exitpolicy TICKER tp1-pending` so later TP2 sizing does not repeat the TP1 trim. Unconfigured quantities remain explicitly unavailable.
- [x] Respect the user-declared non-sellable `18003765.FD` in report output, UI and sell-command backend guard; keep NAV tracking and cash-equivalent valuation.
- [x] Apply an automatic conservative 30% TP1 partial-sale fraction to eligible whole-share equities, rounded down to standard increments. If TP1 rounds to zero (NVDA at 3 whole shares), show zero and the reason rather than inventing a fractional share. Do not assume SPUS fractional increments, and keep `18003765.FD` non-sellable.
- [ ] Add primary-source verification and stronger ticker/company relevance matching.

## NEWS-4: portfolio-aware decision policy

Allowed decision labels:
- Strong Buy Candidate, Buy Candidate, Add/Accumulate, Hold, Wait, Take Partial Profit, Reduce Position, Exit Review, Avoid.

Distinguish new-entry decisions from adding to an existing holding. The deterministic decision layer must enforce:
- stale/unknown price data blocks strong buy conclusions;
- provisional/short-history IPO analysis cannot become a strong buy;
- insufficient evidence results in Wait/Uncertain, not a fabricated neutral or bullish conclusion;
- breached stop triggers Exit Review / risk action and cannot be overridden by positive headlines;
- cash sufficiency and concentration are checked before an add candidate;
- USD and MYR accounting and risk remain separate;
- TP1/TP2/SL quantities are computed from actual available quantity and configured sale fractions, with rounding/lot rules made explicit;
- no order execution and no automatic portfolio mutation.

The AI may recommend a decision category with reasoning, but deterministic gates own the final permitted action and all quantities.

## NEWS-5: UI

Show a compact decision card per holding:
- action and confidence;
- news freshness and latest relevant headlines;
- positive/negative/mixed evidence;
- technical confirmation/conflict;
- current SL, TP1, TP2 and trailing-stop status;
- shares/units to sell at each target and remaining shares;
- suggested add amount only when cash and risk calculations support it;
- source links and as-of timestamps.

Add a portfolio-wide view to rank positions by changed thesis/risk, not simply headline sentiment.

## NEWS-6: validation and backtesting

- Unit tests for RSS parsing, date handling, deduplication, unsafe URLs, provider failures and size caps.
- Deterministic tests for event classifications, hard risk gates and TP/SL quantity allocation.
- Fixture-based tests for positive, negative, conflicting, irrelevant, stale and missing news.
- Historical walk-forward evaluation with publication-time discipline: never expose future articles to past decisions.
- Track false positives, missed material events, action turnover, drawdown and benchmark comparison.
- Keep paper/simulation results separate from actual portfolio performance.

## Caching and free-tier budget

Use Cloudflare KV for a short-lived cache keyed by normalised ticker + company name + locale + query version. Cache successful empty results briefly; cache provider failures only briefly and distinctly. Do not repeatedly fetch the same ticker on every chat message. Prefer one bounded news refresh per ticker per cache window and a small per-request ticker budget. D1 persistence of reviewed events can be considered after relevance and duplicate handling are stable.

## Non-goals and guardrails

- No paid news API, paid LLM, broker connection or order placement.
- No claim that RSS discovery is exhaustive or real-time.
- No sentiment-only buy/sell decisions.
- No invented publication dates, event facts, prices, targets, confidence percentages or quantities.
- No blending USD and MYR.
- No removal or weakening of existing indicator, bracket, trailing-stop, IPO-maturity or portfolio-risk safeguards.

## Delivery sequence

1. NEWS-1 parser/provider, KV cache and bounded Worker/chat integration (implemented on feature branch).
2. NEWS-2 broader event classification, relevance confidence and primary-source verification.
3. NEWS-3 explicit structured evidence-versus-indicator/SL/TP comparison (the current AI prompt requests this synthesis, but it is not yet a separately validated deterministic output).
4. NEWS-4 deterministic portfolio decision policy, add/accumulate gates and TP/SL quantity calculations.
5. NEWS-5 UI.
6. NEWS-6 historical validation.

CI success, production deployment and live provider availability are separate verification states.


## Exit policy command

- `/exitpolicy TICKER` shows the automatic default or saved custom override.
- `/exitpolicy TICKER TP1_PERCENT LOT_SIZE` optionally overrides the automatic defaults with a custom partial TP1 percentage (1–99) and lot increment, for example `/exitpolicy 0480 40 100`.
- `/exitpolicy TICKER tp1-filled` marks the configured TP1 trim as completed after the actual sale has been recorded; `/exitpolicy TICKER tp1-pending` resets that stage if needed.
- `/exitpolicy TICKER clear` removes the custom override and returns to automatic defaults when eligible.
- TP1 is rounded down to the configured lot increment. TP2 quantity is conditional on TP1 having filled; if TP2 is reached first, the then-current full remaining holding applies. SL quantity is the full current remaining position.
- Automatic defaults are limited to whole-share equities: MYR equities use a conservative 100-unit Bursa normal board lot, USD equities use 1 whole share. Fractional holdings, ETFs and MMFs are not automatically sized; SPUS remains unconfigured pending broker confirmation. Optional custom overrides and TP1 stage are stored in the existing D1 `settings` table; no schema migration is required. No order is created.


## Holdings sellability and lot-size audit

See [HOLDINGS_EXIT_POLICY_AUDIT.md](./HOLDINGS_EXIT_POLICY_AUDIT.md) for the 30 November 2026 holdings snapshot and per-position checks. `18003765.FD` is explicitly non-sellable and blocked before any sell write. Bursa normal board lot is 100 units, while odd-lot orders are handled on a separate market; SPUS fractional sale increments remain unconfigured pending the user's broker rules. The snapshot is not a live D1 read, and the recommended TP1 percentage is 30%, subject to per-ticker lot-size eligibility.

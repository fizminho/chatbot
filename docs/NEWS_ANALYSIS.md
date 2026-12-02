# News discovery and portfolio analysis

## Current flow

1. The Worker builds the deterministic portfolio report from D1 and Yahoo daily candles.
2. For each positive-quantity equity or ETF holding (up to eight tickers), src/news/context.ts retrieves keyless RSS discovery results. MMFs are excluded.
3. src/news/rss.ts queries Google News RSS and Bing News RSS independently, sequentially, with a 7-second timeout and bounded feed size. Repeated Google HTTP 429/503, timeout or network failures open a shared 15-minute Cloudflare KV circuit breaker; other Google failures use a 5-minute cooldown. The first Google failure pauses further Google requests for the remaining tickers in the same portfolio analysis.
4. RSS and Atom entries are parsed, and articles are limited to the latest 14 days, merged, deduplicated by normalized headline and publisher, sorted newest-first, and capped at 12 per ticker. A failure from one provider does not discard the other provider's usable articles. If the surviving provider returns zero articles while the other provider fails, coverage is marked unavailable rather than incorrectly reported as a successful empty search; diagnostics identify both the failed provider and the empty response.
5. Headline categories and tone are keyword hints only. src/calc/news-assessment.ts combines those hints with deterministic management status, market-data freshness, technical signal, SL/TP/trailing levels, exit plan and concentration.
6. Gemini receives the computed report, sourced news context, deterministic news overlay and position scenarios. It writes commentary only. It cannot change calculated values or place orders.

## Safety rules

- Google/Bing RSS are discovery feeds, not primary-source verification.
- Open the publisher article, then verify material events against issuer, exchange or regulator announcements before acting.
- Headlines, including positive headlines, never create a Buy/Add instruction.
- News does not change indicators, stop-loss, TP1, TP2, trailing stops, exit quantities, cash, holdings or orders.
- Deterministic risk gates remain authoritative. Stale/unknown prices, stop breaches, provisional short histories, weak reward/risk and concentration are not overridden by headlines.
- Duplicate syndicated headlines from the same publisher are collapsed and must not be treated as independent confirmation.
- A successful empty feed is not evidence that a company has no material news.
- When Google News is cooling down, the remaining results are Bing-only and `coverage.partialTickers` identifies affected holdings. If Bing also returns no usable articles, coverage is unavailable rather than a successful empty search.
- Provider cooldown state is stored separately from per-ticker article caches. Bing remains active during Google cooldown; no paid provider or AI service is introduced.
- The cache key version is bumped when provider aggregation changes, so old single-provider cache entries are not reused.

## Limits

- RSS providers can omit, delay or misattribute stories. Ticker/company-name matches can still be ambiguous.
- Headline classification is intentionally lightweight and can misread context, negation or sarcasm.
- This does not provide full-text article extraction, exchange-announcement crawling, intraday news monitoring or a guaranteed complete news universe.
- No paid news API or paid LLM is introduced. Gemini remains optional and uses the configured free-model allowlist; Gemini 3 models use `thinking_level`, while Gemini 2.5 models use the legacy `thinking_budget` with a 512-token minimum for Flash-Lite. Deterministic fallback remains available.

## Validation

 test/news-rss-aggregation.test.ts covers both-provider aggregation, syndicated duplicate handling, newest-first ordering, single-provider failure and total provider failure. Run the repository's standard npm test and npm run build workflows before merge.


## Material-event and thesis-impact triage

- Each headline receives deterministic triage fields: `eventNature` (company-specific, sector/macro, general commentary or unclear), `materiality` (high, medium, low or unverified), and `thesisRelevance` (direct fundamental, indirect context, commentary only or unassessed).
- Capital raising, debt/liquidity and regulatory/legal headlines are elevated as high-priority verification topics. Earnings, guidance, contracts/orders and management are medium-priority topics. These are keyword-based triage labels, not confirmed severity or financial impact.
- `primarySourceVerified` is always false for RSS discovery. The analyser must not describe an item as confirmed until the issuer, exchange or regulator source is actually supplied and verified.
- Commentary and broad sector stories are not treated as company announcements. They may provide context but cannot independently alter a position decision.
- AI commentary must connect each relevant event to existing deterministic technical and risk evidence, identify what is unknown, and state what primary-source evidence is needed. It must not invent revenue, earnings, price impact or revised SL/TP values.
- When explaining exit plans, AI commentary must distinguish the configured TP1 target from the actual rounded TP1 sell percentage, state the exact TP2 remainder after TP1 fills, and clarify that TP2 reached first applies to the full then-current quantity. An exit-policy override is optional and must never use a guessed broker trading increment.
- Keep deterministic decision overlays separate from illustrative position scenarios. Scenario labels are not recommendations; label scenario tables accordingly and never use a generic "Action" heading that can be confused with the authoritative decision overlay. If an illustrative HOLD row appears beside an authoritative REDUCE_RISK decision, explicitly say HOLD is only the financial comparison baseline, not advice to maintain the position, and REDUCE_RISK remains authoritative. Apply the same rule to WAIT and any other scenario/decision mismatch.
- Explain position concentration from the HOLD scenario’s `positionWeightPct`, which is calculated against the native-currency sleeve including that sleeve’s cash. State the denominator explicitly, such as “X% of the USD portfolio including USD cash”. Do not substitute the news overlay `concentration.weightPct` when its basis is `combined_myr`; combined MYR values and combined-MYR concentration are display-only and must not determine or justify concentration, a 25% risk threshold or a decision rationale. If the native-sleeve HOLD weight is missing, state that concentration is unavailable rather than deriving it.
- When the authoritative overlay is `REDUCE_RISK` and the illustrative scenario includes `HOLD`, place this exact clarification immediately after the scenario heading: “HOLD is a hypothetical financial baseline, not advice to maintain this position. REDUCE_RISK remains the authoritative decision.” Do not leave the HOLD baseline phrased as an instruction to maintain, keep or continue holding.
- Existing hard risk gates and no-auto-buy/no-order rules remain authoritative. The news layer remains read-only.

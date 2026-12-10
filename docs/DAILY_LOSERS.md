# Daily Losers Full-Universe Assessment

The dedicated Losers tab fetches provider-ranked daily decliners for the US and Bursa Malaysia. The provider list is a discovery universe only. The application applies deterministic eligibility checks and ranks eligible names by traded value (close × volume); AI providers do not select, rank or filter candidates.

## Providers

- US: Yahoo Finance predefined `day_losers` screener.
- Bursa Malaysia: Oanor Bursa screener, `GET https://api.oanor.com/klse-api/v1/screener?by=losers&limit=100`.

These are provider-ranked daily percentage decliners. They are not a calculation of net selling pressure, traded-value ranking, or proof of institutional selling. Provider lists and market data can be delayed or incomplete.

## Bursa API key

Oanor offers a free plan with a monthly request quota. Create a free API key with Oanor, then add it to Cloudflare Workers as the secret `OANOR_API_KEY` for the `sembang` Worker. Do not put the key in source control.

For local Wrangler development, add `OANOR_API_KEY=...` to the ignored `.dev.vars` file. The example file is `.dev.vars.example`.

If the key is missing or the provider is unavailable, the Bursa section displays the reason and the US provider universe can still be analysed.

## Deterministic full-universe selection

- The provider retrieval methods and provider-returned universe are unchanged.
- Only negative performers with positive price, positive volume and a finite positive traded value enter the deterministic eligible set.
- Eligible candidates are ordered by traded value descending, with ticker as a stable tie-breaker. There is no top-20 truncation.
- Gemini and ILMU are not called to select, rank or filter candidates.
- The screen displays only `candidate_stabilising` results. Other verdicts remain internal to the assessment journal and are not presented as potential setups.

## Automatic volatility class

The Daily Losers analyser sends `volatilityClass: "auto"`. The Worker derives the volatility class from ATR as a percentage of the latest close: below 1.5% is low, 1.5% to below 4% is normal, and 4% or above is high. An ATR-percentile input can override these absolute bands (≤20th percentile low, ≥80th percentile high); the current legacy indicator response does not yet provide that percentile, so current classifications use ATR% only. `LOSERS_AUTO_VOLATILITY=on` (the default) makes the ATR-derived class authoritative for requests that use `volatilityClass: "auto"`. The response also includes `volatilityClassShadow` as a compatibility alias of the same computed class; it is no longer a separate shadow value. `off` is the kill switch: the calculation is disabled and the legacy normal multiplier applies. When ATR is unavailable, the Worker reports `auto_fallback_insufficient_data`. The manual Opportunities form continues to accept low, normal or high.

## Liquidity and analysis behaviour

For every eligible provider ticker, the app requests up to one year of daily Yahoo candles (the provider may return fewer) and reports current provider volume (shares), current traded value (price × volume), and 20-session average daily traded value (daily close × volume, averaged across the full 20-session sample including zero-volume sessions). Bursa requires a complete 20-session sample; US additionally requires at least 60 daily bars.

Bursa analysis runs only when all four hard rules pass: 20-session average daily traded value ≥ RM300,000; at least 15 active trading sessions out of 20; current provider traded value ≥ RM100,000; and the ordinary-equity tick-to-price ratio is ≤1.5%. Tick sizes use the Bursa Malaysia Participating Organisations’ Trading Manual v36.0, Chapter 2.9 (page 23): RM0.005 below RM1, RM0.01 from RM1 to below RM10, RM0.02 from RM10 to below RM100, and RM0.10 at RM100 and above. Counters that fail or lack enough history remain visible and are labelled Watchlist only. They are not sent to the analysis endpoint. The current gate is for ordinary equities only; warrants, structured products, ETFs, bonds and loan stocks remain excluded by the provider normalisation. Bursa trading status is also normalised when the provider supplies it: explicit `suspended` and `halted` flags block analysis, while explicit `active` is accepted. The published Oanor screener example does not expose a trading-status field, so when status is absent the app labels positive current-volume evidence as `active_by_recent_volume` (a proxy, not an exchange-confirmed status); if neither status nor positive volume evidence exists, the candidate remains Watchlist only. This limitation is visible in the UI as `volume proxy`. US analysis runs only when all four hard rules pass: latest price ≥ USD5; at least 60 daily bars are available; 20-session average daily traded value ≥ USD5,000,000; and at least 15 active sessions exist in the last 20. Failed counters remain visible as Watchlist only and are not sent to the analysis endpoint. Both markets also require the latest Yahoo daily candle date to exactly equal the provider session date. Any mismatch, including a weekend or holiday mismatch, blocks analysis as `data_skew`; missing timestamps also block. The weekday distance is retained only as diagnostic metadata, not as a tolerance.

Official tick schedule: [Bursa Malaysia Participating Organisations’ Trading Manual v36.0, Chapter 2.9](https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/65e1a47ccd34aaccd96e5ef0/POs_Trading_Manual_v36_4_March_2024.pdf#page=43). Trading-status definitions: [Bursa Malaysia Trading Manual v36.0, Chapter 5.1](https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/65e1a47ccd34aaccd96e5ef0/POs_Trading_Manual_v36_4_March_2024.pdf#page=64). Oanor screener response reference: [GET /v1/screener](https://www.oanor.com/api/klse-api/get-v1-screener).

## Yahoo history refresh budget

The Losers endpoint refreshes at most 12 uncached Yahoo symbols per request across both markets. A market-specific request can use all 12; a combined US+MY request splits the allowance evenly at six per market. When the V2 pipeline is enabled (`LOSERS_PIPELINE_V2=on`), one benchmark symbol per market (^GSPC for US and ^KLSE for Bursa) is reserved inside that same budget if it is not cached. Valid KV cache hits do not consume the budget. A candidate that needs a new Yahoo lookup after the budget is exhausted is returned as `deferred_by_budget` and remains Watchlist only; refresh the market again after earlier histories have been cached to process the remaining candidates. The response reports `historyBudget.used` and `historyBudget.deferred`; the benchmark refresh is included in `used`. Each enriched candidate also reports `dataFreshnessStatus`, `dataProviderSessionDate`, `dataYahooSessionDate` and diagnostic `dataSkewSessions`; unavailable timestamps fail closed. The budget counts unique ticker symbols requiring a fresh lookup, not the number of HTTP requests made by Yahoo symbol resolution. The scheduled research backfill applies the same 12-symbol ceiling across uncached benchmarks, claimed baseline-queue candidates, and watchlist/outcome ticker histories. It counts only a validated `market:yahoo:daily:v5:<symbol>` cache hit as cached because `getYahooDailyData` does not fall back to the retained evaluation-history key. Queue claims are leased atomically and oldest-first so the daily backfill and minute drain share one concurrency-safe backlog.

## Daily Losers v2 research assessment and authority

`LOSERS_PIPELINE_V2=on` runs the benchmark, drop-cause, stabilisation, news, journal, watchlist and outcome pipeline, and the V2 verdict is authoritative for the research label; legacy v1 sizing remains visible as a reference. `off` is the kill switch and disables the V2 research pipeline. The `shadow` value has been removed. This activation does not establish predictive edge; the multi-week baseline evaluation remains incomplete.

The V2 assessment composes:
- Benchmark-relative drop causes (`market_wide`, `gap_event`, `drift_selloff`, `capitulation`, `large_unexplained`, `unclassified`).
- Trend context and four stabilisation checks (higher low, volume contraction after a recent spike, RSI turn-up, and reclaim).
- Bracket v2 structural resistance and a prior-high/SMA5 trigger. The research stop anchors below the lowest low of the latest five sessions, then subtracts 0.25 ATR and half the historical 95th-percentile overnight gap (when available); a minimum 2R structural target is required.
- A bounded recent-news overlay for up to ten eligible gap/drift/capitulation names per market, ordered by the same deterministic research score used by the basket planner (stabilisation, structural reward/risk, relative strength and high-volatility penalty), with ticker tie-breaking. One RSS provider call is allowed per ticker; Google is preferred and Bing is used after a short Google cooldown. Yahoo RSS fallback is disabled.
- V2 verdicts such as `candidate_stabilising`, `watch_trigger_pending`, `watch_only`, `avoid_falling_knife` and `avoid_news_driven`.

Missing benchmark, invalid candles, unknown news for cause-specific declines, or missing structural levels cannot create a candidate. Gap events wait at least three sessions, extended to five for earnings-related or unexplained large gaps. High volatility, confirmed `TREND_DOWN` and capitulation apply a 0.5 sizing factor.

The 60-session relative-strength gate uses an initial -10 percentage-point excess-return threshold. This and the other classification thresholds are research hypotheses, not calibrated signals. Regime confirmation requires the same raw regime evidence on two consecutive observed closes; the prior evidence is read from the D1 journal. The V2 panel is a research classification; no orders, holdings or cash are changed. When `LOSERS_PIPELINE_V2=on`, its deterministic verdict is the authoritative Daily Losers research label in the UI; the baseline comparison remains measurement-only. The pipeline persists full deterministic assessments for hard-filter passers from the complete provider-decliner universe. Every provider decliner with valid provider session metadata is enqueued with its original timestamp and session date. The scheduled research run performs the same original-session validation and full V2 assessment for up to two queued names per invocation within the existing 12-symbol Yahoo budget. The authenticated same-origin `POST /api/opportunities/losers/run-research` endpoint can run an immediate batch of up to two queued names, reusing the same hard filters, benchmark alignment, news overlay, retry limit and Yahoo budget. Larger synchronous batches remain intentionally avoided after the 10-candidate version hit Worker error 1102 during live processing. The research and baseline pipeline does not modify holdings, cash or trades. Only names passing the market hard filters on their original provider session enter in_pool; stale, missing-session, or filter-failing names never enter the baseline. Queue retries are bounded to five attempts. Full-universe assessed rows contribute to the relevant verdict buckets; previously stored baseline-only rows remain identifiable and excluded from verdict-specific buckets. It also persists a watchlist that expires after ten observed exchange sessions; a 30-calendar-day expiry is only a safety bound when valid candle history is unavailable. Watchlist entries are not shown in the Potential Setups screen. A separate 09:30 UTC (17:30 Malaysia time) weekday cron re-evaluates up to six watchlist names and backfills 1/5/10/20-session outcomes, with a combined maximum of 12 Yahoo symbols per invocation (up to two benchmarks and ten ticker histories). Historical hold-out evaluation and threshold calibration remain pending.

## Analysis behaviour

- Per-market scenario budgets are not part of the Daily Losers screen. The separate shared basket planner uses one budget across selected current-session candidates.
- Results are illustrative and read-only. No order, holding, transaction, or cash movement is created.
- The provider-universe response is cached for up to 30 minutes. Refreshing again within that window reuses the same provider snapshot.
- Existing provider sources, traded-value eligibility rules, liquidity thresholds, freshness checks and V2 verdict criteria remain unchanged. The top-20 cap is removed. Yahoo history is still processed within the existing per-request budget, with remaining eligible names retained in the durable queue. The visible list contains only confirmed `candidate_stabilising` setups.

## Source references

- Yahoo Finance predefined screener: `https://finance.yahoo.com/research-hub/screener/losers/`
- Oanor Bursa Malaysia API: `https://www.oanor.com/api/klse-api`


## Shared basket planning

The authenticated `POST /api/opportunities/losers/plan` endpoint accepts only selected current-session `candidate_stabilising` journal rows. It derives portfolio NAV, native cash, existing stop exposure and the fresh USD/MYR quote from the server-side report, then greedily applies a shared budget, native-wallet cash, per-name weight, aggregate stop-risk, lot-size and one-name-per-sector constraints. Sector is read from `instrument_config`; candidates without a configured sector share an `unknown` cluster, so at most one such name is allocated. Ranking is a deterministic research ordering from stabilisation count, structural reward/risk and relative strength, not a probability. Allocations are illustrative only and never create orders. The UI displays a single shared basket, excluded-name reasons, triggered watchlist entries and a short explanation of provider ranking.


## Live evaluation

`GET /api/opportunities/losers/evaluation` groups completed 5/10/20-session outcomes by market, verdict and drop cause, and compares each bucket's mean excess return with the full `in_pool` provider-decliner cohort for the same market and horizon. It reports mean/median excess return, hit rate, mean MAE, MAE relative to the journaled stop, and stop-hit rate only when the bucket has at least 30 benchmark-complete observations. Smaller buckets expose only their sample count and `insufficient sample`. This is live journal evidence, not a historical backtest; it has no survivorship adjustment and does not authorize switching v1 off.

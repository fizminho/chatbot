# Phase 3: Brackets v2 and trailing stops

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


**Status:** V2 is authoritative for mature positions with at least 60 valid daily bars, standard-history mode and a valid V2 structural stop. V1 remains the explicitly provisional fallback when V2 cannot establish a valid market/level set or when history is limited.

## Safety boundary

- Mature positions meeting the authority criteria use V2 structural stop/targets and the V2 ratcheted high-watermark stop for management, exit planning, portfolio risk and sizing.
- Limited-history positions, IPO discovery and securities with unavailable V2 exchange/price-level evidence retain the existing V1 provisional path; the report exposes `levelsAuthority` as `v1` or `v2`.
- V1 trailing state continues to be maintained for comparison/rollback, but it does not override V2 levels for mature positions.
- No order execution or broker API is present.
- Migration 0013 adds v2 watermark and initial-risk columns to the existing position_trailing_state table. Migration 0020 adds `levels_authority` to position monitoring history so V1 and V2 target anchors cannot contaminate one another. The normal Wrangler deployment workflow applies migrations; no manual SQLite or local migration step is required.
- V2 intraday breach is informational only. The daily-close path remains authoritative.
- The time-stop advisory remains inactive until Phase 4 supplies a deterministic decision score.

## Bracket methodology

- Volatility class is derived from ATR percentage and the rolling ATR percentile. Low is below 1.5% ATR; high is at least 4%; percentile at or above 80 overrides to high and at or below 20 overrides to low.
- ATR stop uses 2.0 / 2.5 / 3.0 ATR for low / normal / high volatility.
- Structure stop uses the 20-bar swing low and most recent confirmed higher low, with a 0.25 ATR buffer.
- The higher of ATR and structure stops is selected only when at least 1 ATR of room remains; otherwise the structure stop is used.
- Half of the 95th-percentile absolute overnight gap is subtracted when available.
- The 20% maximum-loss cap is a safety rail. If it is already beyond the current close, no valid protective stop is fabricated.
- Targets use confirmed swing highs, Donchian-55, 52-week high, Bollinger upper in RANGE, or a confirmed measured move. If no structural target exists, lower-confidence square-root-of-time ATR projections are used.
- TP1 must clear at least 0.75R. R/R is measured from current close to target over current close to stop.
- Gross break-even is shown. Fee-adjusted break-even is withheld when fee/FX inputs are incomplete.

## Exchange tick handling

Yahoo exchangeName and fullExchangeName metadata are retained in the stock-data cache and classified before v2 bracket calculation:

- Bursa listings, including Bursa-listed USD securities, use Bursa price bands.
- US NMS listings use the conservative USD 0.01 grid at or above USD1 and USD 0.0001 below USD1. The USD 0.01 grid remains valid as a coarser increment for NMS stocks assigned USD 0.005.
- US OTC listings are not treated as NMS stocks. V2 bracket generation is withheld rather than applying SEC Rule 612.
- USD listings with missing exchange identity are withheld until the market is known.
- Bursa ETF subtype is not yet captured by instrument configuration. The tick helper therefore withholds ETF tick rounding unless the subtype is explicitly supplied.

Bursa bands are based on the Participating Organisations' Trading Manual, version 36.02.9, tick-size table (PDF page 23): general securities 0.5 sen below RM1, 1 sen from RM1 to RM9.99, 2 sen from RM10 to RM99.98 and 10 sen from RM100; bond ETF 0.1 sen; equity/commodity ETF 0.1, 0.5 or 1 sen by price band; ETBS 1 sen. The manual also lists corresponding cent bands for USD, EUR, AUD and SGD Bursa securities.

Official Bursa source: https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/65ead6cbe6414a1e16de8b8e/POs_Trading_Manual_v36_4_March_2024.pdf

SEC Rule 612's amended USD 0.005 tier for certain NMS stocks remains under temporary exemptive relief until the first business day of November 2027. The current USD 0.01 fallback is conservative, not a claim about each symbol's assigned tier.

Official SEC sources:
- https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/tick-sizes
- https://www.sec.gov/newsroom/speeches-statements/atkins-statement-minimum-pricing-increments-access-fee-caps-061126
- https://www.sec.gov/files/rules/exorders/2026/34-105656.pdf

## Trailing methodology

- V2 stores both high and close watermark series; high is the default Chandelier watermark.
- Added shares do not reset the global watermark or loosen the global stop. Cost-basis changes preserve the watermark and initial risk anchor.
- Profit stages use 3.0 ATR before +1R, 2.5 ATR after +1R and 2.0 ATR after TP1 is filled.
- After TP1 and +1.5R, the effective stop has a break-even floor at average cost. Where the tick is known, the floor rounds upward so it cannot be rounded below average cost.
- The latest recorded buy price is retained as the informational lot-entry basis on every report, adjusted for known split events since that purchase. Imported holdings without a buy record use average cost as a fallback. The lot stop rounds down when a tick is known.
- Splits adjust both watermark series, prior stop and initial risk into the new price scale.
- Intraday breach is a fresh-price warning only; it never overrides the daily-close logic.
- Time-stop advisory requires at least 30 bars held, less than 0.5 ATR absolute return and a supplied non-positive decision score. The score is not yet supplied, so this remains inactive pending Phase 4.

## Known limitations

- Portfolio average-cost replay and transaction-lot accounting do not yet fully process corporate-action splits. The v2 trailing reference adjusts its own lot-entry reference when Yahoo supplies the split event, but this is not a replacement for the Phase 8 accounting work.
- The current instrument configuration does not identify Bursa bond ETF, equity ETF, commodity ETF or ETBS subtypes. Unknown ETF tick size is therefore not guessed.
- US OTC and unknown-market V2 brackets are withheld. Those positions retain the V1 provisional path rather than silently assuming a tick schedule. Trailing chandelier math may still be shown as an unrounded analytical level where a tick schedule is unavailable; it is not an order price.
- No empirical hit-rate samples are available yet, so the empirical break-even path cannot qualify an add-candidate.

## Validation

- TypeScript tests cover bracket targets, stop invariants, tick classification, volatility, trailing stages, split handling, intraday freshness and time-stop gating.
- Python references cover bracket and trailing state calculations.
- Both CI and Validate workflows passed on the Phase 3 merge commit. Follow-up tick/lot-state corrections must pass both workflows before merge.

## Rollback

Revert the V2 authority adapter and the `levelsAuthority` promotion in portfolio orchestration. V1 trailing columns remain maintained, and V2 watermark columns may remain in D1 unused. No trade or broker integration is involved.
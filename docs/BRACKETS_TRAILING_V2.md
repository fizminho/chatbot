# Phase 3: Brackets v2 and trailing v2

**Status:** Implemented in shadow mode for review. V1 remains authoritative. No execution, order creation, or automatic action-label changes are introduced.

## Scope

- calculateBracketV2 is an additive structural bracket. It does not mutate the v1 calculateBracket result.
- classifyVolatility provides the v2 volatility class from ATR percentage and its historical percentile.
- getTickSize centralises exchange-aware tick rounding. Unknown US exchange identity and US OTC listings withhold v2 levels rather than borrowing the NMS schedule.
- updateTrailingStateV2 uses a daily high watermark, a non-loosening global stop, profit-stage tightening, a separate informational lot stop, split adjustment and an advisory time-stop flag.
- V2 state is isolated in KV under trailing:v2:<ticker>. No D1 migration is required.
- V2 bracket, trailing, sizing and exit allocation appear as report sections marked shadow only. The existing v1 action, bracket and trailing calculations remain authoritative.

## Volatility classification

- Low: ATR% below 1.5%.
- High: ATR% at or above 4.0%.
- Otherwise normal.
- Rolling ATR% percentile at or above 80 overrides to high; at or below 20 overrides to low.
- Missing ATR produces a provisional normal class with an unavailable-evidence note.

The same v2 class feeds bracket multipliers, exit allocation and sizing. Sizing confidence factors are low 1.00×, normal 0.90× and high 0.75×, multiplied by the existing confidence factor.

## Bracket methodology

1. Volatility multiplier: low = 2.0 ATR, normal = 2.5 ATR, high = 3.0 ATR.
2. ATR stop = close − multiplier × ATR14.
3. Structure stop = confirmed higher low (when available), otherwise 20-bar swing low, less 0.25 ATR.
4. Choose the higher/tighter ATR or structure stop only when it still leaves at least 1 ATR of room; otherwise fall back to the structure stop.
5. Subtract half of the 95th-percentile absolute overnight gap when available.
6. Apply the 20% average-cost loss cap as a safety rail, not the primary stop driver. If the cap is already above the latest close, withhold the bracket.
7. TP1 is the nearest valid resistance above the close plus the 0.1 ATR clearance test. If it is less than 0.75R away, report no clean target rather than manufacturing a risk multiple.
8. TP2 is the next resistance or a measured move. If there is no structure target, use 1.0× and 1.6× ATR × √20 projections, explicitly labelled lower-confidence volatility projections.
9. Report gross and fee-adjusted break-even win rates. Missing FX/fee inputs withhold the net figure. A bracket-level add-candidate flag requires at least 2R, or at least 30 resolved samples with an observed hit rate at least 10 percentage points above break-even. This flag is not the unified decision engine's ADD_CANDIDATE action.

## Tick-size evidence and limitations

### Bursa Malaysia

The tick bands in src/calc/ticks.ts are transcribed from Bursa Malaysia's Participating Organisations' Trading Manual, version 36.02.9, tick-size table (PDF page 23):

- General RM-quoted securities: 0.5 sen below RM1; 1 sen from RM1 to RM9.99; 2 sen from RM10 to RM99.98; 10 sen from RM100.
- Bond-based ETF: 0.1 sen at any price.
- Equity-based and commodity-based ETF: 0.1 sen below RM1; 0.5 sen from RM1 to RM2.995; 1 sen from RM3.
- ETBS: 1 sen at any price.
- The manual also lists corresponding dollar-cent bands for securities quoted in USD, EUR, AUD and SGD.

Source: https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/65ead6cbe6414a1e16de8b8e/POs_Trading_Manual_v36_4_March_2024.pdf

The report's current instrument model does not yet expose bond ETF / ETBS subtype configuration to the bracket call. getTickSize supports those explicit subtypes, but portfolio wiring currently uses the general equity/ETF mapping. Do not infer a bond ETF or ETBS subtype from ticker text.

### US listings

SEC Rule 612 historically provides USD 0.01 at or above USD1 and USD 0.0001 below USD1. The SEC's 2024 amendments created a USD 0.005 tier for certain NMS stocks at or above USD1, but the SEC extended the amended Rule 612 implementation relief until the first business day of November 2027. This implementation therefore uses USD0.01 as a conservative general fallback at or above USD1, not as a claim that every symbol's assigned minimum increment is exactly USD0.01. It does not have the spread data needed to identify a symbol's eventual assigned 0.005/0.01 tier. OTC listings are not NMS stocks and are withheld rather than assigned the NMS schedule.

Sources:
- SEC Small Entity Compliance Guide: https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/tick-sizes
- SEC June 11, 2026 statement on the extension to November 2027: https://www.sec.gov/newsroom/speeches-statements/atkins-statement-minimum-pricing-increments-access-fee-caps-061126
- SEC exemptive order: https://www.sec.gov/files/rules/exorders/2026/34-105656.pdf

Tick sizes are price-grid assumptions for calculation and display, not a promise that a broker or execution venue will accept an order at that increment. This app remains read-only.

## Trailing methodology

- The global watermark is the highest daily high, not the highest close.
- Adding shares never resets the global watermark or loosens the global stop.
- A new lot receives a separate informational stop based on latest buy price; average cost is used only when no latest buy price is available.
- Profit-stage multiplier: 3.0 ATR before +1R, 2.5 ATR after +1R, and 2.0 ATR after TP1 is recorded as filled.
- After +1.5R and TP1 fill, the global stop has a break-even floor at average cost, rounded upward to a valid tick.
- A stalled position requires at least 30 bars held, absolute close-to-average-cost distance below 0.5 ATR, and a non-positive v2 research composite. It is an advisory review flag only.
- A split adjusts the stored watermark, global stop, initial entry, initial risk, lot entry and lot stop into the post-split price scale.
- Out-of-order candles do not roll state backwards.
- A zero-quantity holding writes a closed marker to KV; a later position starts a fresh state.
- The optional intraday-breach alert is not enabled. Daily-close logic remains the only stop-breach basis.

## V2 exit allocation

The existing automatic exit policy is reused with v2 volatility class and structural reward/risk. When the TP1 target itself is more than 2.5 ATR above SMA20, TP1 allocation increases by five percentage points, capped at 65%. The extension is not applied after TP1 is marked filled. The target-distance check is calculated from the TP1 target, not merely the current close.

## Validation checklist

- [x] TypeScript and Python references for brackets, ticks, volatility and trailing.
- [x] Added-share watermark invariant and lot-stop separation.
- [x] Split-adjusted global and lot state.
- [x] Break-even floor cannot be rounded below average cost.
- [x] OTC and unknown-US-exchange tick assumptions are withheld.
- [ ] npm run build, npm test, Python reference tests and GitHub CI green on this branch.
- [ ] Review shadow output on representative Bursa, US NMS, OTC, thin-history and split-adjusted cases before merge.

## Rollback

Keep the report's v2 sections disabled/ignored and retain the existing v1 paths. The v2 KV prefix is separate; it can be left dormant without changing D1 or v1 state. Do not enable v2 as authoritative until the later backtest/calibration phase accepts it.
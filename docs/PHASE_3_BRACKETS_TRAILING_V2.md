# Phase 3: Brackets v2 and trailing stops

## Safety boundary

- V2 brackets, trailing state, exit allocation and sizing are shadow outputs. They do not replace the v1 bracket, management state, or current position sizing.
- No orders are placed. The advisor remains read-only.
- No D1 schema change is required. Experimental v2 trailing state is stored separately in KV under `trailing:v2:<TICKER>` with a one-year TTL.
- Existing v1 trailing state and its close-watermark/add-share reset behaviour are unchanged.

## Exchange tick sizes

The table is implemented in `src/calc/ticks.ts`; stops round down, targets round up, and a maximum-loss cap rounds up so the safety rail is not silently breached.

### Bursa Malaysia

The current Bursa Participating Organisations' Trading Manual, Version 26.02.9, Chapter 2.9, gives these ticks:

| Security class | Price | Tick |
|---|---:|---:|
| General securities | below 1.00 | 0.005 |
| General securities | 1.00–9.99 | 0.01 |
| General securities | 10.00–99.98 | 0.02 |
| General securities | 100.00 and above | 0.10 |
| Bond-based ETF | any price | 0.001 |
| Equity/commodity ETF | below 1.00 | 0.001 |
| Equity/commodity ETF | 1.00–2.995 | 0.005 |
| Equity/commodity ETF | 3.00 and above | 0.01 |
| ETBS | any price | 0.01 |

The same general and ETF schedules are stated for USD, EUR, AUD and SGD Bursa securities. Yahoo exchange metadata distinguishes Bursa USD listings from US listings. Generic `assetType: "etf"` uses the equity/commodity ETF schedule; the tick helper also supports explicit `bond_etf` and `etbs` subtypes.

### US NMS securities

As of 4 December 2026, SEC Rule 612's existing increments remain operative: USD 0.01 at or above USD 1.00 and USD 0.0001 below USD 1.00. The amended USD 0.005 tier for certain NMS stocks has temporary exemptive relief until the first business day of November 2027. Below USD 1.00, Rule 612 permits USD 0.0001, but market centres may still require a coarser increment.

OTC listings are not treated as NMS stocks. If Yahoo identifies an OTC listing, or exchange identity is missing, v2 bracket generation is withheld rather than guessing a tick size.

## Volatility class

- Low: ATR% below 1.5%.
- High: ATR% at or above 4.0%.
- Otherwise normal.
- Rolling ATR% percentile at or above 80 overrides to high; at or below 20 overrides to low.
- Missing ATR returns a provisional normal class with an unavailable-evidence note.

The class is used by v2 bracket multipliers, v2 exit allocation and v2 sizing. Sizing haircuts are low 1.00x, normal 0.90x and high 0.75x, multiplied by the existing confidence factor.

## V2 bracket

- ATR stop multiplier: low 2.0, normal 2.5, high 3.0.
- Structure stop: most recent confirmed higher low, otherwise the 20-bar swing low, less 0.25 ATR.
- Select the higher of ATR and structure stops only when it leaves at least 1 ATR of room; otherwise fall back to the structure stop.
- Subtract half the 95th-percentile absolute overnight gap when that evidence exists.
- Apply a 20% maximum-loss cap as a safety rail, not as the primary stop. If the cap is already above market, flag the cap as breached instead of fabricating a protective stop.
- Resistance candidates: confirmed swing highs from the last 60 bars, Donchian-55 high, 52-week high, Bollinger upper band in RANGE only, and a measured move after a close breakout above the prior 20-bar base high.
- TP1 is the nearest candidate above last price plus a 0.1 ATR cushion, and must be at least 0.75R away. Otherwise return `no_clean_target`.
- TP2 is the next resistance or measured move, capped by the 52-week high.
- Only when no structure target exists, use ATR projections: TP1 = close + 1.0 x ATR x sqrt(20); TP2 = close + 1.6 x ATR x sqrt(20).
- R/R is measured from current close to target over current close to stop, not derived from target multiples.
- Show gross break-even win rate beside R/R. Net break-even is calculated with the Moomoo MY fee model only when all fee inputs are complete.
- `ADD_CANDIDATE` requires at least 2R, or at least 30 resolved samples with hit rate at least 10 percentage points above fee-adjusted break-even. The journal currently has no resolved-outcome sample feed, so the empirical path remains unavailable.

## V2 trailing

- Uses daily high as the global watermark; v1 remains close-based.
- Ratchets the global stop and never loosens it.
- Added shares preserve the global watermark and global stop. The latest lot gets a separate protective stop based on latest buy price minus the stage ATR multiple; average cost is a labelled fallback.
- Multiplier is 3.0 ATR before +1R, 2.5 ATR after +1R, and 2.0 ATR after TP1.
- Add a break-even floor only after TP1 is filled and +1.5R has been reached.
- Split ratios adjust the stored high, stop, R and lot levels.
- After at least 30 bars, if absolute return is below 0.5 ATR and research composite is non-positive, flag `stalled_position` / `TRIM_REVIEW`. This is advisory only.
- Intraday breach alerts are deferred; daily-close logic remains authoritative.

## V2 exit allocation

The existing automatic exit policy is reused with v2 volatility class and v2 reward/risk. If the projected TP1 price is more than 2.5 ATR above the current SMA20, estimate that distance as current close-to-SMA20 ATR distance plus (TP1 minus current close) divided by current ATR. Increase TP1 fraction by 5 percentage points, capped at 65%. This projection holds current SMA20 and ATR constant; do not apply it after TP1 is already filled.

## Validation

- TypeScript tests cover exchange ticks, directional rounding, volatility classification, confirmed swing structure, bracket stops/targets, trailing stages, lot preservation, split adjustment, extension allocation and v2 sizing.
- Python reference tests mirror tick tables, volatility classification, swing structure, bracket logic, trailing state, exit allocation and the v2 sizing volatility multiplier.
- All v2 outputs are explicitly marked shadow-only until the controlled switch-over phase.

## Official references

- Bursa Malaysia, Participating Organisations' Trading Manual, Version 26.02.9, Chapter 2.9, tick-size tables: https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/5f2d2d9039fba22a6f208748/App_3_POs_Trading_Manual_v26_highlighted.pdf
- SEC Rule 612 FAQ: https://www.sec.gov/divisions/marketreg/subpenny612faq.htm
- SEC statement dated 11 June 2026 extending the amended Rule 612 compliance relief until the first business day of November 2027: https://www.sec.gov/newsroom/speeches-statements/atkins-statement-minimum-pricing-increments-access-fee-caps-061126
- Federal Register text of the amended Rule 612: https://www.govinfo.gov/content/pkg/FR-2024-10-08/pdf/2024-21867.pdf

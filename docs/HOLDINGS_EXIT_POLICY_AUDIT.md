# Holdings sellability and exit-policy audit

**Snapshot basis:** the latest holdings supplied by the user on 30 November 2026. This is not a live D1 read. Quantities must be reconciled against the signed-in dashboard after the feature branch is deployed.

## Holdings review

| Ticker | Asset | Currency | Quantity | Average cost | Sellability | Exit/lot-size status |
|---|---|---:|---:|---:|---|---|
| 0480 | SKACAP equity | MYR | 2,900 | 0.3900 | Sellable | Bursa normal board lot is 100 units; use 100 for standard-lot sizing. Odd-lot orders (1–99) are a separate market and broker handling may differ. Technical brackets previously lacked sufficient history. |
| 0482 | MYDCD equity | MYR | 2,100 | 0.5500 | Sellable | Bursa normal board lot is 100 units; use 100 for standard-lot sizing. Odd-lot orders (1–99) are a separate market and broker handling may differ. Technical brackets previously lacked sufficient history. |
| 18003765.FD | Maybank Retail Money Market-I Fund | MYR | 2,507.8502 | 1.0100 | **Non-sellable** | NAV tracking only. No TP1/TP2/SL, no equity-style sale sizing, and Sembang blocks sell/redemption recording for this ticker. |
| AAPL | Apple equity | USD | 7 | 200.1000 | Sellable | Whole-share increment 1 is a conservative sizing assumption; broker fractional policy is not needed for the current whole-share holding. |
| NVDA | NVIDIA equity | USD | 3 | 156.4200 | Sellable | Whole-share increment 1 is a conservative sizing assumption; broker fractional policy is not needed for the current whole-share holding. |
| SPUS | SP Funds S&P 500 Shariah ETF | USD | 15.0997 | 55.3080 | Sellable | Fractional quantity is present. Do not assume a 1-share or 0.0001 increment until the user's broker confirms its fractional sell rules for this ETF. Leave exit sizing unconfigured meanwhile. |

Cash snapshot: USD 0 and MYR 0.

## Implementation changes

- Portfolio reports expose a `sellable` flag. `18003765.FD` is always `false`.
- The domain sell command rejects `18003765.FD` before any database write. The API trade route uses this same domain command, so it is protected too.
- Holdings UI removes the "Sell / Redeem" action for `18003765.FD` and shows "Non-sellable · NAV tracking only".
- Gemini is instructed to respect the report sellability flag and never recommend selling or redeeming this fund.
- The fund remains included in MYR allocation and NAV valuation, but excluded from equity-style stop risk and exit brackets.

## Recommended conservative exit policy

**Recommended TP1 fraction: 30% of the position**, rounded down to the configured lot increment. TP2 sells the remaining quantity only after TP1 is marked filled. The stop-loss applies to the full quantity still held. This is a planning convention, not a guarantee that a target will execute or that a partial sale is optimal.

For the supplied snapshot:

| Ticker | TP1 fraction | Lot increment | TP1 quantity on snapshot | Remaining for TP2 | Decision |
|---|---:|---:|---:|---:|---|
| 0480 | 30% | 100 | 800 | 2,100 | Configure. 870 rounds down to 800 standard-board-lot units. |
| 0482 | 30% | 100 | 600 | 1,500 | Configure. 630 rounds down to 600 standard-board-lot units. |
| AAPL | 30% | 1 | 2 | 5 | Automatic default. 2.1 rounds down to 2 whole shares. |
| NVDA | 30% automatic default | 1 | 0 | 3 | Automatic sizing applies, but 30% rounds down to zero whole shares. The report shows TP1 as 0 and TP2 as the full 3 shares; no fractional share is invented. |
| SPUS | 30% | Unconfirmed | Not calculated | Not calculated | Keep automatic sizing unavailable until the broker confirms fractional ETF sell increments and eligibility. |
| 18003765.FD | N/A | N/A | N/A | N/A | Non-sellable; no exit policy. |

The snapshot quantities are illustrative only. Reconcile them against live holdings after deployment. These are automatic read-only defaults, not stored per-ticker settings, orders or trades. Optional per-ticker overrides are available only when broker rules differ.

## Lot-size policy

- Bursa Malaysia's normal board lot is 100 units. Bursa also has a separate odd-lot market for 1–99 units. Sources: [Bursa Malaysia Trading Manual](https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/65ead6cbe6414a1e16de8b8e/POs_Trading_Manual_v36_4_March_2024.pdf#page=23) and [Bursa odd-lot market description](https://www.bursamalaysia.com/sites/5d809dcf39fba22790cad230/assets/60a22fd439fba25c7b58035c/Annexure_2_-_POs_Trading_Manual.pdf#page=21).
- Fractional US stock/ETF trading is broker- and security-dependent. The SEC investor bulletin specifically advises checking the broker's eligibility and execution rules: [Investor.gov fractional share bulletin](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/fractional-share-investing-buying-slice-instead-whole-share).
- The automatic default TP1 fraction is 30% for eligible whole-share equities. A per-ticker `/exitpolicy TICKER TP1_PERCENT LOT_SIZE` setting is an optional override, not a prerequisite.
- Suggested lot increments for 0480 and 0482: 100 for normal board-lot sizing. If odd-lot selling is desired, the broker's actual odd-lot support must be reflected rather than pretending 100 is universal.
- Suggested increments for AAPL and NVDA: 1 unless the user's broker's fractional trading rules are confirmed.
- SPUS: lot increment remains unconfigured pending broker confirmation.

## Remaining verification

1. After deployment, compare the live dashboard holdings against this snapshot, especially any quantity changes since 30 November.
2. Confirm broker odd-lot handling for Bursa and fractional ETF sell increments for SPUS.
3. Confirm any broker-specific exceptions to the automatic standard increments. SPUS remains unconfigured until fractional ETF sell increments are confirmed.

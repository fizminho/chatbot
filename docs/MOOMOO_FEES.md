# Moomoo Malaysia fee estimation

**Profile:** `moomoo-my-2026-12`  
**Effective from:** 3 December 2026  
**Broker entity:** Moomoo Securities Malaysia Sdn. Bhd.  
**Purpose:** read-only estimates for portfolio scenarios. This does not connect to Moomoo, retrieve contract notes or place orders.

## Why the Malaysian profile is used

US-listed holdings in this portfolio are held through the user's Moomoo Malaysia account. Do not apply the separate Moomoo Financial Inc. US-resident or non-US-resident tariffs.

## US stocks and ETFs

- Commission: 0.03% of transaction value, rounded up to US$0.01 per order for both buys and sells.
- Platform fee: US$0.99 per order.
- Orders below one share: commission waived; platform fee 0.99% of transaction value, capped at US$0.99 and rounded up to US$0.01. Settlement, SEC and TAF charges are waived for these fractional orders.
- Orders of one share or more: settlement US$0.003/share, capped at 1% of trade value; CAT fee for NMS/OTC shares; SEC and TAF are sell-side charges only.
- Malaysian stamp duty applies to US securities and is converted from MYR into USD. The estimator requires a valid USD/MYR rate; without it, the result is partial and net proceeds are withheld.
- ADR custody fees are issuer-specific and excluded.

## Bursa Malaysia

- Commission: 0.03% of transaction value, rounded up to RM0.01 per order for both buys and sells.
- Platform fee: RM3 per order.
- Clearing fee: 0.03% of transaction value, capped at RM1,000 per trade amalgamation.
- Stamp duty: RM1 per RM1,000 or part thereof. Ordinary shares have a RM1,000 cap; REITs and company/structured warrants have a RM200 cap.
- Bursa-listed ETFs are stamp-duty exempt through 31 December 2028.
- 8% SST applies to commission, platform and clearing fees for the product classes listed by Moomoo MY (including ETFs, REITs and warrants). The current implementation applies it to those non-ordinary-share instrument classes; ordinary shares do not receive SST in this profile.

## Calculation boundaries

- Estimates assume one order. Order-level commission/platform fees are charged once, even if the order fills in multiple trades. Trade-amalgamation across separate orders is not inferred because order IDs and fill dates are not available in scenario inputs.
- Buy estimates are now shown in Potential Buy analysis and the Buy/Sell transaction review. The fee field remains editable so the actual contract-note fee can replace the estimate.
- Fee estimates are reported in the trade currency. Wallet buying power is separately converted to the trade currency using a fresh Yahoo USD/MYR daily close, and the combined MYR equivalent is displayed. This is an indicative affordability calculation only; neither wallet is actually converted or mutated.
- Sell scenarios report gross proceeds, estimated fees, net proceeds and net cash-after-fees separately. Buy scenarios report gross purchase value, estimated fees and total purchase cost.
- If a required input (notably USD/MYR for US stamp duty) is missing, net proceeds and net cash-after-fees are null, not fabricated.
- ADR custody, account-specific promotions, fee waivers, FX spread, exchange-rate execution spread and any future tariff changes are not estimated.
- Actual contract notes take precedence. This is an estimate, not a guaranteed broker quote.

## Official references

- [Moomoo MY: US stocks, ETFs, REITs and fractional shares](https://www.moomoo.com/my/support/topic9_136)
- [Moomoo MY: Malaysia stocks, ETFs, REITs and warrants](https://www.moomoo.com/my/support/topic9_137)
- [Moomoo MY: fractional-share trading rules](https://www.moomoo.com/my/support/topic9_193)

The fee values are kept in `src/calc/fees.ts` as a versioned profile, separate from the calculation logic. Update the profile and regression tests when Moomoo publishes a changed schedule.

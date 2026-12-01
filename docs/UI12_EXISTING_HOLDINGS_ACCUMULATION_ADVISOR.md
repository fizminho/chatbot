# UI-12: Existing Holdings Accumulation Advisor

**Status:** Implemented in source; GitHub Actions validation pending.  
**Date:** 1 December 2026

## Goal
Help decide whether adding to an existing equity/ETF holding is more sensible than simply holding or following the existing stop reference. The feature is a read-only decision aid, not an order instruction.

## User flow
- Open Holdings, select an equity/ETF, then choose **Add more analysis**.
- The existing Opportunities sizing form is prefilled with that holding's ticker, Yahoo symbol, asset type, currency and volatility class.
- The user chooses a hypothetical quantity or budget and fee. The initial quantity is one share/unit for editing, not a suggested trade size.
- Results show the existing holding's management status, hypothetical post-buy average cost, cash impact, projected weight, and an accumulation decision.
- MMFs do not offer equity accumulation analysis.

## Deterministic decision rules
- **Reduce risk:** latest daily close is at/below the existing stop reference. Do not average down into a breached stop.
- **Wait:** stale/unknown market data, negative technical signal, RSI >= 70, stop-watch state, missing stop/TP1, or less than 1R remaining reward to TP1.
- **Hold:** hypothetical cash would be negative, projected weight exceeds the existing 25% review threshold, or existing management is already protecting gains / TP targets.
- **Add more may be reasonable:** fresh daily data, existing stop unbreached, at least 1R to TP1, no overbought/negative/stop-watch caution, sufficient cash and projected weight at or below 25%.

The advisor reports the hypothetical total-position loss to the unchanged existing stop. It must never lower or widen the existing stop to make an add-on appear acceptable. The 25% threshold is a review flag, not a universal suitability rule.

## Data and safety
- Uses Yahoo daily close, not an intraday quote.
- Uses the existing portfolio cash ledger and same-currency valuation. USD and MYR remain separate.
- Uses existing bracket, indicator, position management and opportunity calculations.
- Hypothetical values are not written to D1. No migration, trade, cash movement, stop update or order is created.
- Results are educational and exclude execution slippage, fees beyond the user-entered fee, lot-size constraints, taxes and gaps.

## Validation
- TypeScript unit tests: `test/accumulation.test.ts`.
- Python reference tests: `python/test_accumulation_reference.py`.
- Existing opportunity API tests continue to cover the read-only sizing endpoint.
- Run the repository's GitHub Actions Validate workflow before treating the feature as accepted.


## UI-12A — Delete holding safeguards

- Position detail includes a Delete holding action with an explicit confirmation.
- Deletion is permitted only for a zero-quantity draft with no linked transactions, cash movements, monitoring history or trailing-stop state.
- Active/non-zero positions must be closed through a recorded sell transaction. Historical holdings remain visible so portfolio performance, realised P/L and cash reconciliation are not silently destroyed.
- The endpoint is Access-authenticated, same-origin checked, idempotent and audited. It deletes only the matching zero-quantity holding row.
- No migration is required. No trade, cash movement or historical snapshot is deleted.

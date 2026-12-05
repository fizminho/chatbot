# Historical Simulator (Phase 1)

The protected `POST /api/simulations/historical` endpoint and `/historical-simulator.html` page provide a price-only historical buy-and-hold replay.

## Inputs
- Market: US (USD) or MY (MYR)
- Ticker (Bursa numeric tickers are mapped to `.KL`)
- Exact entry and exit trading-session dates
- Quantity (defaults to one share)

## Method
- Entry and exit use the selected sessions' daily closing prices.
- Maximum favourable/adverse excursion use daily highs/lows from entry through exit.
- Peak-to-trough drawdown tracks the running highest daily high and subsequent daily low.
- The selected dates must exist exactly in the returned Yahoo daily series; no nearest-date substitution occurs.
- A single ticker history request is made per simulation, using the existing Yahoo cache.

## Limitations
This phase does not reconstruct the historical Decision Engine verdict. It excludes fees, taxes, dividends, interest and historical FX conversion. Results remain in native instrument currency. Historical fundamentals and news are not replayed. Do not use this price-only result as evidence of strategy edge.

## Next phase
Add a point-in-time decision replay only after verifying the availability of historical decision inputs. Never substitute current fundamentals/news for historical inputs.

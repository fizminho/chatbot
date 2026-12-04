# Daily Top Losers Shortlist

The dedicated Losers tab fetches provider-ranked daily losers for the US and Bursa Malaysia, then run each ticker through the existing read-only Potential Buy analysis endpoint.

## Providers

- US: Yahoo Finance predefined `day_losers` screener. The app keeps the first 20 eligible US ordinary-equity symbols from the provider's ranking.
- Bursa Malaysia: Oanor Bursa screener, `GET https://api.oanor.com/klse-api/v1/screener?by=losers&limit=100`. The app keeps the first 20 eligible negative-change ordinary-share rows.

These are provider-ranked daily percentage decliners. They are not a calculation of net selling pressure, traded-value ranking, or proof of institutional selling. Provider lists and market data can be delayed or incomplete.

## Bursa API key

Oanor offers a free plan with a monthly request quota. Create a free API key with Oanor, then add it to Cloudflare Workers as the secret `OANOR_API_KEY` for the `sembang` Worker. Do not put the key in source control.

For local Wrangler development, add `OANOR_API_KEY=...` to the ignored `.dev.vars` file. The example file is `.dev.vars.example`.

If the key is missing or the provider is unavailable, the Bursa section displays the reason and the US shortlist can still be analysed.

## Liquidity and analysis behaviour

For every shortlisted ticker, the app also loads up to 20 daily Yahoo candles and reports current provider volume (shares), current traded value (price × volume), and 20-session average daily traded value (daily close × volume, averaged across the full 20-session sample including zero-volume sessions). The latest 20-session sample must be available to pass the Bursa gate.

Bursa Potential Buy analysis runs only when all three rules pass: 20-session average daily traded value ≥ RM300,000; at least 15 active trading sessions out of 20; and current provider traded value ≥ RM100,000. Counters that fail or lack enough history remain visible and are labelled Watchlist only. They are not sent to the Potential Buy analysis endpoint. US results display the same volume and turnover context but are not subject to Bursa-specific thresholds.

## Analysis behaviour

- US and Bursa budgets are independent and editable in the Losers tab.
- The entered market budget is applied separately to each ticker, not divided across the 20 names.
- Every candidate is analysed as an equity using the existing Potential Buy API, daily Yahoo candles, Moomoo Malaysia fee estimator, and combined USD/MYR buying-power calculation.
- Results are illustrative and read-only. No order, holding, transaction, or cash movement is created.
- The provider shortlist response is cached for up to 30 minutes. Refreshing again within that window reuses the same provider snapshot.
- Each result shows the provider's daily percentage change, the existing engine's verdict, estimated quantity, stop, TP1, and estimated buy fee where available.

## Source references

- Yahoo Finance predefined screener: `https://finance.yahoo.com/research-hub/screener/losers/`
- Oanor Bursa Malaysia API: `https://www.oanor.com/api/klse-api`

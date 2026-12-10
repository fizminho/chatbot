# Workstream B: Analyser and Opportunities

## Existing API contracts captured

### Analyser
- `GET /api/positions/:ticker/chart`: returns ticker identity, Yahoo symbol, currency, dated daily candles, levels, indicators, management and evidence. Money-market funds return `chart_not_applicable` (422); the UI explains that equity technical analysis does not apply.
- `GET /api/news?ticker=:ticker`: response envelope `{ generatedAt, news }`; `news` is the Worker `PortfolioNewsContext`. `refresh=1` explicitly refreshes provider retrieval.
- `GET /api/positions/:ticker/analyses`: response `{ ticker, analyses }`, retaining provider/model, timestamps, structured snapshots and analysis text.
- `POST /api/positions/:ticker/analyse`: request `{ refreshNews: true }`, response `{ analysis }` (201). New records are prepended without discarding previous saved records.

### Opportunities
- `GET /api/opportunities/losers?market=US|MY&refresh=0|1|assessments`: response envelope `{ markets }`. `refresh=0` uses the 30-minute cache; `refresh=1` fetches a provider snapshot; `refresh=assessments` reuses the saved provider session while refreshing assessments.
- `POST /api/opportunities/analyse`: request includes `ticker`, optional `yahooSymbol`, `assetType`, `currency`, `volatilityClass`, and exactly one of `quantity` or `spend`. Response contains Worker-calculated analysis, bracket, fee, cash, freshness and research artifact fields. Bursa symbol resolution is performed by the Worker when omitted.
- US and Bursa list refreshes and V1 assessment budgets remain separate. Refreshing a market runs its V1 candidate assessment using the configured per-market spend budget; the cached list can also be assessed independently.
- This React slice does not automatically drain the V2 queue. Queue progress, retry state and explicit V2 actions remain a separate migration item.

## Boundaries
- Same-origin requests only. No Worker routes, D1 schema, production assets, calculations or deployment changed.
- Existing provider shortlist, liquidity filters, Yahoo history budgets, Bursa symbol resolver, combined-currency buying power, Moomoo fees and portfolio-fit calculations remain authoritative.
- Opportunity analysis is hypothetical and never creates a holding, cash movement or trade.
- The frontend imports Worker domain types where available; opportunity results are displayed as returned, not recalculated in the browser.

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

## Workstream B: AI Chat and Portfolio News

### AI Chat
- `GET /api/history?session_id=:uuid`: response `{ messages }`. This reads the existing short-lived Worker cache. The frontend reuses the existing `portfolio-advisor-session-v1` browser key to retain session continuity; it does not create a new chat-history database or persistent message store.
- `POST /api/chat`: request `{ message, session_id }`, with message length and UUID validated by the Worker; response `{ reply, session_id, meta: { source, as_of } }`.
- Chat renders the existing safe Markdown subset (headings, lists, links, emphasis, inline code and tables) without injecting HTML. External links are HTTPS-only.
- The current portfolio review and position-planning prompt suggestions are retained, including the `/report` command. Assistant replies have a Copy all action.

### Portfolio News
- `GET /api/news`: response `{ generatedAt, news }`, where `news` is `PortfolioNewsContext` with provider, retrievedAt, coverage, positions and limitations.
- `GET /api/news?refresh=1`: explicit provider refresh. The default request reuses the existing Worker/KV news cache. A ticker-scoped request remains supported by the same endpoint.
- The React view shows per-ticker retrieval status, headline publisher/date, keyword triage labels, partial/unavailable coverage and the source/interpretation limitations. Headlines are clearly presented as unverified discovery, not facts or deterministic decision overrides.
- Retry refreshes use the existing all-portfolio news refresh path. No additional API route or browser-side news classification is introduced.

### Boundaries
- No Worker routes, D1 schema, AI prompts/provider routing, chat cache semantics, news retrieval/cache policy, production `public/` assets or deployment changed.
- No trade, holding or cash mutations are made by Chat or News.

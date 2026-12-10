# Workstream B: Diagnostics, Historical Research and Portfolio Data

## Diagnostics APIs

- `GET /api/diagnostics` returns Worker version/deployment metadata and per-table/per-column schema readiness.
- `GET /api/decision-outcomes/readiness` returns the existing outcome-journal readiness, policy version, and measurement-only flag.
- `GET /api/decision-triggers` returns unseen, active and recent deterministic monitoring triggers.
- `POST /api/decision-triggers/ack` marks currently active triggers as seen. It does not resolve or clear the trigger.
- `POST /api/decision-outcomes/backfill` refreshes the normal portfolio report/cache path and runs the measurement-only outcome backfill. The UI requires an explicit confirmation before invoking it. It does not change active decisions.

## Historical technical research API

- `POST /api/research/historical-universe`
- Request: `{ market: "US" | "MY", fromDate, toDate, tickers: string[] }`.
- Ticker list is limited to 1-8 unique symbols. Bursa symbols are resolved through the existing Worker Yahoo-symbol resolver. The Worker checks Yahoo currency against the selected market.
- Response groups historical point-in-time technical research by legacy technical indicator label and V2 technical feature score bucket, with 5, 20 and 60 trading-session forward observations.
- This is not a full historical V1/V2 decision-policy replay. It excludes historical fundamentals, news, event calendar, portfolio sizing, trailing stops, fees and historical FX.
- Average metrics are withheld below 30 completed observations for each bucket/horizon. The interface repeats the source limitations and does not present research scores as probabilities or trade instructions.

## Portfolio data APIs

### Position CSV import
- `POST /api/import/preview` accepts `{ positions }` and returns validation, resolved Yahoo symbols, conflicts and rows.
- `POST /api/import/confirm` revalidates the same positions and creates zero-quantity holding drafts.
- Existing tickers are never overwritten. The UI supports the Worker 1-50 row limit and displays the resolved symbol before confirmation.
- Supported CSV columns: `ticker,name,assetType,currency,yahooSymbol,volClass`. Required columns are ticker, name, assetType and currency.

### Full backup and restore
- `GET /api/export` returns a JSON backup attachment.
- `POST /api/restore/preview` accepts `{ backup }` and returns validated record counts, current database counts, exported date, warning and the required confirmation phrase.
- `POST /api/restore/confirm` accepts `{ backup, confirmation }`. It requires the exact phrase `RESTORE PORTFOLIO`, revalidates the payload, audits the mutation and uses an atomic D1 batch.
- Full restore replaces holdings, transactions, cash movements, dividends, selected settings, monitoring/trailing state and portfolio value history. Chat history and audit records are retained.
- The interface requires a backup file preview, shows both incoming and current record counts, repeats the destructive warning and requires the exact confirmation phrase before the Worker call.

### Single-instrument historical price simulation
- `POST /api/simulations/historical`
- Request: `{ market, ticker, entryDate, exitDate, quantity }`, where `market` is `US` or `MY` and both dates must be exact completed trading-session closes.
- Success: the existing simulation result (`entryPrice`, `exitPrice`, `investedValue`, `endingValue`, `profitLoss`, `returnPct`, `tradingSessions`, excursion and drawdown fields, `peakDate`, `troughDate`) plus `technicalTimeline`, `researchReplay`, `yahooSymbol`, `exchangeName`, `source`, `historyRange` and the Worker-authored `limitations` list.
- Failure envelopes stay the Worker's own: `invalid_simulation_request`, `market_currency_mismatch` (422), `historical_prices_unavailable` (422), `historical_technical_replay_unavailable` (422) and `historical_simulation_unavailable` (502).
- The screen renders the Worker's `limitations` verbatim, labels the result price-only research and repeats that withheld forward-outcome averages are not a performance claim. No calculation is repeated in the browser.

## Migration boundaries

- These React workspaces call existing Worker APIs only.
- No Worker route, D1 schema/migration, calculations, authentication, cron or production `public/` assets changed.
- Existing production screens remain available until separate parity review and an approved cutover.

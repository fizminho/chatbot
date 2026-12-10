# Workstream B: Activity, Cash and Performance

## Existing Worker API contracts captured before UI migration

### Activity
- `GET /api/activity?limit=50&before=:id`: returns `{ transactions, nextCursor }`.
- Optional `ticker=:ticker` scopes the same endpoint to one holding. The React Activity screen omits the ticker to show the portfolio-wide ledger.
- Transaction rows retain the Worker field names: `id`, `ticker`, `side`, `qty`, `price`, `fee`, `ts`, `currency`, and `usd_myr_rate`.
- The cursor is the last transaction ID and is independent from the cash movement cursor.

### Cash movements
- `GET /api/cash-movements?limit=50&before=:id`: returns `{ movements, balances, wallets, combinedMyr, usdMyrRate, fxAsOf, nextCursor }`.
- Wallet balances are derived from the existing cash ledger. Combined MYR is unavailable when a validated USD/MYR rate is unavailable.
- `POST /api/cash-movements`: request fields are `currency`, `type`, `amount`, and `description`; optional dividend fields are `ticker`, `grossAmount`, `taxAmount`, `shares`, `perShare`, `exDate`, and `payDate`.
- The UI uses a fresh `Idempotency-Key` for each submit. It preserves the Worker sign convention: withdrawals and fees are entered as positive amounts and are signed negative by the Worker; adjustment entries may be positive or negative. A ticker-linked dividend must reconcile gross less tax to the entered net amount.
- The Worker remains authoritative for validation, idempotency, audit records and ledger writes.

### Portfolio performance
- `GET /api/portfolio-history?currency=MYR|USD&limit=180`: returns `{ currency, points, baselineDate, summary, performance }`.
- Snapshot points retain values, invested amount, cash, external flow, pricing completeness, cumulative external flow and absolute change excluding external flows.
- The return objects expose `status`, `annualizedReturnPct`, `totalReturnPct`, `observationCount`, `startDate` and `endDate`. Missing or incomplete observations remain unavailable, not zero.
- The absolute change excluding external flows is a currency amount, not a percentage.

### Decision outcome measurement
- `GET /api/decision-outcomes/evaluation?horizon=20`: returns the available/unavailable status, worker version, measurement mode, policy version, legacy horizon aggregates, `byPolicyVersion`, paired decision counts, action flip rates, performance breakdowns, quality summary and explanatory note.
- The React screen displays the V1/V2 policy comparison using the existing 5, 20 and 60 trading-session observations. It withholds return and hit-rate metrics below the Worker minimum sample of 30 resolved observations.
- These are descriptive journal measurements only. They are not predictive-performance claims and do not change active portfolio decisions.

## React migration boundaries
- The new Activity screen reads the existing transaction API; the Holdings screen's ticker-scoped transaction panel continues using the same API.
- Cash movements are the only mutation in this slice. The UI does not create trades or holdings from cash entries.
- Performance screens only read the existing portfolio-history and decision-outcome APIs. No browser-side return, accounting, decision or risk calculations are introduced.
- No Worker routes, D1 schema, migrations, calculations, authentication, scheduled jobs, production `public/` assets or deployment changed.
- Existing production screens remain live until full functional parity and a separately reviewed cutover.

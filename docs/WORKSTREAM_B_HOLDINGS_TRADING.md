# Workstream B: Holdings detail and trade interactions

## Captured existing API contracts

### Read transaction activity
- `GET /api/activity?ticker={TICKER}&limit=50`
- Success: `{ transactions, nextCursor }`
- Each transaction uses the existing database fields: `id`, `ticker`, `side`, `qty`, `price`, `fee`, `ts`, `currency`, `usd_myr_rate`.
- Pagination uses `nextCursor`; this screen currently reads the first 50 rows.

### Estimate broker fees and buying power
- `POST /api/fees/estimate`
- Request: `{ ticker, side, quantity, price }`
- Success: `{ ticker, side, currency, estimate, wallets, combinedMyr, buyingPower, usdMyrRate, fxAsOf, buyingPowerCurrency }`
- `estimate` is a versioned Moomoo fee estimate or null for money-market funds. Partial estimates remain partial; the UI requires a manually entered actual fee before recording a trade when no complete estimate is available.

### Record a trade
- `POST /api/positions/{ticker}/trades`
- Request: `{ side, quantity, price, fee }`
- Requires same-origin request and an `Idempotency-Key` header.
- Success (201): `{ message, ticker, side }`
- Existing Worker accounting and audited mutation pipeline remain authoritative.

## Holding maintenance slice

The React holdings workspace now also covers the legacy portfolio maintenance actions. All four use the existing Worker endpoints, the existing audited-mutation pipeline and the same `Idempotency-Key` requirement. No new server route or client-side financial calculation was added.

### Create a holding
- `POST /api/positions`
- Request: `{ ticker, name, assetType, currency }` (`assetType` is `equity` | `etf` | `mmf`; `currency` is `USD` | `MYR`).
- Requires same-origin request and an `Idempotency-Key` header.
- Success (201): `{ message, ticker }`.
- Bursa Yahoo symbols are resolved by the Worker. When the Worker returns `yahoo_symbol_unresolved` (422) the failure is surfaced rather than guessed around.
- Failure envelopes stay the Worker's own: `invalid_request`, `invalid_yahoo_symbol`, `idempotency_key_required`, `idempotency_key_conflict`, `mutation_in_progress`.

### Update holdings metadata
- `PATCH /api/positions/{ticker}`
- Request: any of `{ name, yahooSymbol, volClass }`. The UI sends `name` and/or `volClass` (`low` | `normal` | `high`).
- Quantity and average cost are never accepted here; they change only through recorded transactions.
- Success: `{ message, ticker }`. `no_changes` and `position_not_found` are surfaced unchanged.

### Update MMF NAV
- `PUT /api/positions/{ticker}/nav`
- Request: `{ price }`, which must be greater than zero.
- Offered only when the holding's asset type is `mmf`; equities and ETFs use market prices.
- Success: `{ message, ticker }`. `invalid_nav` is surfaced unchanged.

### Delete an empty holding draft
- `DELETE /api/positions/{ticker}`
- Request: `{ confirmation: "DELETE HOLDING" }`.
- Offered only when the holding quantity is zero, matching the legacy rule.
- The Worker still refuses deletion with `position_not_empty`, `position_has_history` (409) or `position_delete_failed`; those messages are shown as-is and the UI never implies the records were removed.

### Interaction rules preserved
- Every maintenance action is reviewed before it is submitted; the confirmation step names the ticker, the changed fields and the fact that portfolio records are updated.
- A failure leaves the form in place with the Worker's message and never shows a successful result.
- A successful action refreshes the dashboard report so holdings, cash and performance stay consistent.

## UI behaviour
- Position quantities, average cost, market price, market value, P/L, sellability and data freshness are read from the dashboard report.
- Buy preview calculates the weighted average cost after fees; sell preview calculates estimated realised P/L and remaining quantity.
- Both sides preview gross value, fee, cash impact, native wallet after trade and combined buying power after trade when validated.
- The trade is submitted only after explicit confirmation.
- Transaction activity is read-only.
- After a successful trade, the dashboard and activity list refresh.

## Safety boundaries
- No new server endpoints or Worker logic.
- No client-side portfolio mutation except the existing trade endpoint.
- No manual conversion of USD and MYR wallets. Combined buying power is displayed only when the API returns it.
- The fee estimate is not treated as the final broker charge. Users may enter the actual fee.
- No changes to production assets or deployment.

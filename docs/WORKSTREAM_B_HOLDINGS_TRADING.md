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

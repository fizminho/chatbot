# Phase 1: instrument configuration and decision journal

**Status:** Implemented for review. This phase records the existing v1 assessment and centralises instrument-specific settings. It does not switch recommendation logic.

## D1 migrations

- `0011_decision_journal.sql` creates `decision_journal` and `decision_outcome`.
- `0012_instrument_config.sql` creates `instrument_config` and seeds the two existing special cases.

Migrations are applied by the existing Wrangler deploy command, which runs remote D1 migrations before deploying the Worker. Do not renumber or edit already-applied migrations.

## Decision journal v1

The existing `/report` command and weekday snapshot cron both use `executeCommand(..., { kind: "report" })`. That deterministic report path now upserts one `decision_v1` row for each position with a valid, dated Yahoo candle and a valid close.

- Unique key: `(ticker, as_of_date, policy_version)`.
- `action` and `legacy_action`: the existing management `actionLabel`.
- `score`, `conviction`, `coverage`, and `regime`: NULL. v1 does not pretend to have a composite score or regime.
- `features_json`: existing management status, signal, RSI/ATR, history length, mode and evidence assessment.
- `gates_json`: freshness, bracket status and sellability.
- `news_decision`: NULL until a news-aware portfolio assessment is actually generated; the chat path then updates the matching dated journal row. The scheduled job does not make extra news requests just to populate this field.

Repeated report/cron runs for the same ticker and candle date update the existing row. The original `created_at` is retained. Manual or undated prices are not journalled.

`decision_outcome` is schema groundwork only. Forward outcome backfill and evaluation belong to the later evaluation phase; no look-ahead data is written now.

## Instrument configuration

`instrument_config` is the source of instrument-specific sellability and order increments. The migration preserves current behaviour:

| Ticker | Type | Sellable | Fractional | Lot size | Minimum order value |
|---|---|---:|---:|---:|---:|
| 18003765.FD | MMF | No | No | N/A | N/A |
| SPUS | ETF | Yes | Yes | 0.0001 | USD 0.01 |

Unconfigured equities retain the existing generic defaults: MYR board lot 100 and USD whole share 1. ETFs remain unavailable for automatic exit sizing until fractional eligibility and increment are explicitly configured. No ticker-specific exceptions remain in report composition, exit sizing or the AI system instruction.

### Chat commands

- `/instrument TICKER` displays the current effective configuration.
- `/instrument TICKER sellable=false`
- `/instrument TICKER lot_size=0.0001 fractional=true min_order_value=0.01`
- `/instrument TICKER strategy=trend sector="Financial Services" benchmark=SPY next_event_date=2026-12-10`
- Use `-` to clear nullable values, e.g. `sector=-` or `next_event_date=-`.

The command applies only to an existing holding. It changes configuration metadata, not quantity, average cost, trades or cash. `asset_type` remains aligned with the holding record and cannot be changed through this command.

## Safety and acceptance

- Existing v1 calculations and action labels remain the source of the displayed report.
- Instrument configuration only supplies existing sellability/order-increment policy and metadata for later decision phases.
- No new market-data requests, AI calls, order placement, or production trade behaviour are introduced.
- Journal writes are idempotent and limited to positions already processed by the report path.
- The normal CI workflow must pass build, tests and Wrangler dry run before merge.

## Known limitation

The journal starts collecting from deployment onward. It does not backfill historical decisions from monitoring history because the prior decision inputs and policy version cannot be reconstructed reliably from the stored snapshots.

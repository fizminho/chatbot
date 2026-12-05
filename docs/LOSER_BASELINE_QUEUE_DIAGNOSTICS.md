# Daily Losers baseline queue rejection diagnostics

The authenticated, read-only endpoint `GET /api/opportunities/losers/queue-diagnostics` groups pending and rejected queue rows by safe reason code and status.

It does not return tickers, company names, provider payloads, or raw `last_error` text. Known categories distinguish unresolved Bursa Yahoo symbols, original-session liquidity/trading-status failures, missing stock sessions, and benchmark-session alignment failures. Other provider messages are grouped into `provider_or_unclassified_error` so raw upstream text cannot leak.

The endpoint checks that migration `0014_loser_baseline_queue.sql` and the required columns exist. It makes no queue changes, retries, portfolio changes, or trades. It remains available only to authenticated users and reports the current shadow/measurement-only mode.

Use it alongside `GET /api/opportunities/losers/queue-status`. A rejected row is terminal in the current queue; do not retry or reclassify it automatically. Investigate aggregate reasons first.
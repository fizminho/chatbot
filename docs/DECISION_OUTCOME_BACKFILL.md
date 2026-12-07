# Decision Engine v2: forward outcome backfill

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


This change implements the missing §6.2 measurement path for the existing decision_journal table.

## What is recorded

For each journal row, the backfill writes one row per completed horizon: 5, 20 and 60 trading bars. Each outcome contains:
- Forward close-to-close return from the decision close
- Maximum adverse excursion from future daily lows
- Maximum favourable excursion from future daily highs
- Whether the recorded stop, TP1 or TP2 was touched by a future low/high

The decision-day candle is excluded. A horizon is not written until the full number of future trading bars exists. A high and low may both touch separate levels within one daily candle; the record reports touches and does not invent an intraday sequence.

## Scheduling and resource budget

The existing 08:30 Malaysia weekday portfolio snapshot first runs the normal report refresh. The outcome backfill then reads only the daily Yahoo KV entries populated by that same refresh. It never calls Yahoo or performs symbol search. Bursa numeric tickers map to their .KL symbols; alphabetic Bursa tickers require an existing cached Yahoo symbol mapping. Missing cache entries are deferred to a later run.

The backfill selects at most 12 ticker groups, prioritises the largest unresolved backlog, processes at most 50 journal rows per invocation, writes outcomes in batches, and uses the unique (journal_id, horizon_days) key for idempotent upserts.

No new migration is needed because decision_outcome was created in 0011_decision_journal.sql.

## Safety and interpretation

This is measurement only. It does not change decisions, scores, portfolio fields, trade actions, or shadow flags. Forward returns are descriptive observations, not predictive guarantees. The outcome flags use future highs/lows strictly after the decision date, preventing look-ahead into the decision itself.

If the daily cache is unavailable, the row is deferred rather than causing an extra market-data request or exceeding the 12-symbol Yahoo budget.

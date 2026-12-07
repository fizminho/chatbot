# Daily Losers baseline queue retry policy

> **Standardisation note:** Shadow-mode rollout flags have been removed. Decision Engine v2, Accounting V2 and the Daily Losers v2 research label are now authoritative (Daily Losers is switched by `LOSERS_PIPELINE_V2=on|off`). Where this historical design note says "shadow", read it as the reference or comparison output described in `docs/ARCHITECTURE_DECISIONS.md`.


The baseline validation queue uses a durable `next_attempt_at` timestamp so repeated manual runs cannot burn through retries while Yahoo data is still catching up.

- Missing original-session stock candles: defer for 24 hours and do not increment the retry count.
- Benchmark candles not aligned to the provider session: defer for 24 hours and do not increment the retry count.
- Yahoo/network fetch failures: increment the retry count and defer for 6 hours.
- Five actual retryable provider failures remain terminal; a later manual request cannot bypass the cooldown.
- A successful validation or a hard-filter rejection is terminal for that queue row.
- The migration requeues only rows previously rejected with the exact known missing-original-session-candle reason. Symbol-resolution failures and hard-filter rejections remain rejected.

The queue status endpoint reports total pending rows separately from currently eligible pending rows, and exposes the next future retry time. The scheduled and manual processing cap remains two candidates per run.

This queue is measurement-only. It does not change holdings, cash, trades, orders, or the live decision policy. Decision Engine V2 and the Daily Losers V2 pipeline remain in shadow mode.

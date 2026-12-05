# Daily Losers baseline queue status

The protected read-only endpoint `GET /api/opportunities/losers/queue-status` verifies the D1 migration and reports aggregate queue counts.

## Response states

- `ready`: the queue table and required columns exist; aggregate counts are available.
- `migration_required`: `loser_baseline_queue` is absent. Apply `migrations/0014_loser_baseline_queue.sql` to the production D1 database.
- `schema_incomplete`: the table exists but one or more required columns are absent.
- `unavailable`: D1 could not be queried.

## Queue counts

The response includes total, pending, processed and rejected rows, pending rows exhausted at five attempts, maximum attempts observed, and the oldest pending creation timestamp. It does not return ticker names, provider payloads or per-candidate errors.

The response also reports the current `LOSERS_PIPELINE_V2` mode and documents the scheduled processing cap (two candidates per weekday run, cron `30 9 * * 1-5`). This endpoint is measurement-only and does not enqueue, process, retry or mutate queue records.

The endpoint requires the same authenticated access as the other private opportunity diagnostics.


## Manual processing CPU guard

The protected manual runner accepts at most two candidates per request. Larger synchronous batches can exceed the Cloudflare Worker CPU budget while loading benchmark and ticker histories and applying original-session filters. Run repeated small batches only after each request completes and verify aggregate queue counts between runs. A terminated Worker request must not be retried at the same batch size; inspect queue status first.

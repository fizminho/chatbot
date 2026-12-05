ALTER TABLE loser_baseline_queue ADD COLUMN next_attempt_at TEXT;

UPDATE loser_baseline_queue
SET next_attempt_at = created_at
WHERE next_attempt_at IS NULL;

-- Missing original-session candles are commonly publication delays, not five independent failures.
-- Recover only this known transient rejection; keep symbol-resolution and hard-filter rejections terminal.
UPDATE loser_baseline_queue
SET status = 'pending',
    attempts = 0,
    last_error = 'Deferred after missing original-session candle; waiting for a fresh Yahoo history check.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    next_attempt_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 day')
WHERE status = 'rejected'
  AND last_error LIKE 'Yahoo history does not contain the original provider session%';

CREATE INDEX IF NOT EXISTS idx_loser_baseline_queue_due
  ON loser_baseline_queue (status, next_attempt_at, created_at);

CREATE TABLE IF NOT EXISTS chat_rate_limit_counters (
  subject_hash TEXT NOT NULL,
  hour_bucket INTEGER NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (subject_hash, hour_bucket)
);
CREATE INDEX IF NOT EXISTS idx_chat_rate_limit_expiry
  ON chat_rate_limit_counters(expires_at);

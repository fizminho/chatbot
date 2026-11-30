CREATE TABLE IF NOT EXISTS gemini_request_limits (
  user_subject TEXT NOT NULL,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_subject, window_started_at)
);

CREATE INDEX IF NOT EXISTS idx_gemini_request_limits_expires
  ON gemini_request_limits(expires_at);

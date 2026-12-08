CREATE TABLE IF NOT EXISTS decision_monitoring_triggers (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL,
  trigger_key TEXT NOT NULL,
  condition TEXT NOT NULL,
  level REAL,
  status TEXT NOT NULL CHECK (status IN ('triggered','still_active','resolved','expired','unable_to_evaluate')),
  first_seen_at TEXT NOT NULL,
  last_evaluated_at TEXT NOT NULL,
  last_transition_at TEXT NOT NULL,
  decision_journal_id TEXT,
  seen_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_decision_monitoring_one_active_trigger
  ON decision_monitoring_triggers(ticker,trigger_key)
  WHERE status IN ('triggered','still_active','unable_to_evaluate');

CREATE INDEX IF NOT EXISTS idx_decision_monitoring_active
  ON decision_monitoring_triggers(status,last_evaluated_at DESC);

CREATE INDEX IF NOT EXISTS idx_decision_monitoring_ticker_date
  ON decision_monitoring_triggers(ticker,first_seen_at DESC);

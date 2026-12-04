CREATE TABLE IF NOT EXISTS decision_journal (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  action TEXT NOT NULL,
  legacy_action TEXT,
  news_decision TEXT,
  score REAL,
  conviction TEXT,
  coverage REAL,
  regime TEXT,
  close REAL NOT NULL,
  stop REAL,
  tp1 REAL,
  tp2 REAL,
  atr REAL,
  features_json TEXT NOT NULL,
  gates_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (ticker, as_of_date, policy_version)
);
CREATE INDEX IF NOT EXISTS idx_decision_journal_ticker_date
  ON decision_journal (ticker, as_of_date DESC);
CREATE INDEX IF NOT EXISTS idx_decision_journal_policy_date
  ON decision_journal (policy_version, as_of_date DESC);

CREATE TABLE IF NOT EXISTS decision_outcome (
  journal_id TEXT NOT NULL REFERENCES decision_journal(id),
  horizon_days INTEGER NOT NULL,
  fwd_return_pct REAL,
  mae_pct REAL,
  mfe_pct REAL,
  stop_hit INTEGER,
  tp1_hit INTEGER,
  tp2_hit INTEGER,
  resolved_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, horizon_days)
);
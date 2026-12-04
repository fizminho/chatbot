CREATE TABLE IF NOT EXISTS loser_candidate_journal (
  id TEXT PRIMARY KEY,
  market TEXT NOT NULL CHECK (market IN ('US', 'MY')),
  ticker TEXT NOT NULL,
  yahoo_symbol TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  losers_verdict TEXT NOT NULL,
  drop_cause TEXT,
  ret_day REAL,
  gap_pct REAL,
  rel_volume REAL,
  residual_z REAL,
  stabilisation_count INTEGER,
  trend_context TEXT,
  close REAL NOT NULL,
  stop REAL,
  tp1 REAL,
  atr REAL,
  features_json TEXT NOT NULL,
  in_pool INTEGER NOT NULL DEFAULT 1 CHECK (in_pool IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (market, ticker, as_of_date, policy_version)
);

CREATE INDEX IF NOT EXISTS idx_loser_journal_date_market
  ON loser_candidate_journal (as_of_date DESC, market, in_pool);
CREATE INDEX IF NOT EXISTS idx_loser_journal_ticker_date
  ON loser_candidate_journal (market, ticker, as_of_date DESC);

CREATE TABLE IF NOT EXISTS loser_watchlist (
  market TEXT NOT NULL CHECK (market IN ('US', 'MY')),
  ticker TEXT NOT NULL,
  added_date TEXT NOT NULL,
  expires_date TEXT NOT NULL,
  trigger_level REAL,
  trigger_text TEXT,
  last_verdict TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (market, ticker)
);

CREATE INDEX IF NOT EXISTS idx_loser_watchlist_expiry
  ON loser_watchlist (expires_date, market);

CREATE TABLE IF NOT EXISTS loser_outcome (
  journal_id TEXT NOT NULL REFERENCES loser_candidate_journal(id),
  horizon_days INTEGER NOT NULL CHECK (horizon_days IN (1, 5, 10, 20)),
  fwd_return_pct REAL,
  fwd_excess_vs_benchmark_pct REAL,
  mae_pct REAL,
  mfe_pct REAL,
  stop_hit INTEGER CHECK (stop_hit IN (0, 1)),
  resolved_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, horizon_days)
);

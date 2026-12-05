CREATE TABLE IF NOT EXISTS loser_baseline_queue (
  id TEXT PRIMARY KEY,
  market TEXT NOT NULL CHECK (market IN ('US', 'MY')),
  ticker TEXT NOT NULL,
  yahoo_symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  provider_as_of TEXT NOT NULL,
  provider_session_date TEXT NOT NULL,
  provider_price REAL NOT NULL,
  provider_change_pct REAL NOT NULL,
  provider_volume REAL,
  provider_traded_value REAL,
  trading_status TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'rejected')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (market, ticker, provider_session_date)
);

CREATE INDEX IF NOT EXISTS idx_loser_baseline_queue_pending
  ON loser_baseline_queue (status, created_at, market, ticker);

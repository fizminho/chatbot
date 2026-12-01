CREATE TABLE IF NOT EXISTS portfolio_mutations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  operation TEXT NOT NULL,
  ticker TEXT,
  request_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed')),
  response_status INTEGER,
  response_body TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE(actor, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_portfolio_mutations_created
  ON portfolio_mutations(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_portfolio_mutations_ticker
  ON portfolio_mutations(ticker, created_at DESC);

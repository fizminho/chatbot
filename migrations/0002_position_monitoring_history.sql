CREATE TABLE IF NOT EXISTS position_monitoring_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker TEXT NOT NULL,
  as_of_date TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  close_price REAL,
  status TEXT NOT NULL,
  stop_loss REAL,
  take_profit1 REAL,
  take_profit2 REAL,
  gain_lock_floor REAL,
  atr14 REAL,
  rsi14 REAL,
  signal TEXT,
  stop_distance_atr REAL,
  UNIQUE(ticker, as_of_date)
);
CREATE INDEX IF NOT EXISTS idx_position_monitoring_history_ticker_date
  ON position_monitoring_history(ticker, as_of_date DESC);

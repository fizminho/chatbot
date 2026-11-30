CREATE TABLE IF NOT EXISTS position_trailing_state (
  ticker TEXT PRIMARY KEY,
  quantity REAL NOT NULL CHECK (quantity >= 0),
  average_cost REAL NOT NULL CHECK (average_cost >= 0),
  highest_close REAL NOT NULL CHECK (highest_close > 0),
  high_watermark_date TEXT NOT NULL,
  trailing_stop REAL,
  last_close REAL NOT NULL CHECK (last_close > 0),
  last_candle_date TEXT NOT NULL,
  atr_multiplier REAL NOT NULL DEFAULT 2.5,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_position_trailing_state_date
  ON position_trailing_state(last_candle_date DESC);

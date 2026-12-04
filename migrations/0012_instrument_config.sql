CREATE TABLE IF NOT EXISTS instrument_config (
  ticker TEXT PRIMARY KEY,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('equity', 'etf', 'mmf')),
  sellable INTEGER NOT NULL DEFAULT 1 CHECK (sellable IN (0, 1)),
  lot_size REAL,
  fractional INTEGER NOT NULL DEFAULT 0 CHECK (fractional IN (0, 1)),
  min_order_value REAL,
  strategy TEXT NOT NULL DEFAULT 'unknown' CHECK (strategy IN ('trend', 'pullback', 'value', 'income', 'unknown')),
  sector TEXT,
  benchmark TEXT,
  next_event_date TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL
);

-- Preserve the two existing instrument-specific behaviours as data, not code.
INSERT OR IGNORE INTO instrument_config
  (ticker, asset_type, sellable, lot_size, fractional, min_order_value, strategy, notes, updated_at)
VALUES
  ('18003765.FD', 'mmf', 0, NULL, 0, NULL, 'income',
   'Money-market fund; not sellable through the Sembang trade workflow.',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('SPUS', 'etf', 1, 0.0001, 1, 0.01, 'unknown',
   'Fractional increment and minimum order value confirmed for the existing broker setup.',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
-- Cash ledger starts with the existing cash settings as a one-time opening balance.
-- Historical trades are deliberately not replayed into cash: those balances already
-- represent the current cash position at the moment this ledger is activated.
CREATE TABLE IF NOT EXISTS cash_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'MYR')),
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'opening_balance', 'deposit', 'withdrawal', 'dividend', 'interest',
    'fee', 'adjustment', 'trade_buy', 'trade_sell'
  )),
  amount REAL NOT NULL CHECK (amount <> 0),
  description TEXT NOT NULL,
  reference_ticker TEXT,
  ts TEXT NOT NULL,
  actor TEXT
);
CREATE INDEX IF NOT EXISTS idx_cash_movements_currency_ts
  ON cash_movements(currency, ts DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_type_ts
  ON cash_movements(movement_type, ts DESC);

INSERT INTO cash_movements(currency, movement_type, amount, description, ts)
SELECT 'USD', 'opening_balance', CAST(value AS REAL),
       'Opening balance carried forward when the cash ledger was activated',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM settings
WHERE key = 'cash_usd' AND CAST(value AS REAL) <> 0;

INSERT INTO cash_movements(currency, movement_type, amount, description, ts)
SELECT 'MYR', 'opening_balance', CAST(value AS REAL),
       'Opening balance carried forward when the cash ledger was activated',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM settings
WHERE key = 'cash_myr' AND CAST(value AS REAL) <> 0;

CREATE TABLE IF NOT EXISTS portfolio_value_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'MYR')),
  snapshot_date TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  total_value REAL,
  invested_value REAL NOT NULL,
  cash_balance REAL NOT NULL,
  net_external_flow REAL NOT NULL DEFAULT 0,
  position_count INTEGER NOT NULL DEFAULT 0,
  priced_positions INTEGER NOT NULL DEFAULT 0,
  unpriced_positions INTEGER NOT NULL DEFAULT 0,
  completeness TEXT NOT NULL CHECK (completeness IN ('complete', 'incomplete', 'manual_data')),
  UNIQUE(currency, snapshot_date)
);
CREATE INDEX IF NOT EXISTS idx_portfolio_value_history_date
  ON portfolio_value_history(currency, snapshot_date DESC);

ALTER TABLE transactions
ADD COLUMN usd_myr_rate REAL
CHECK (usd_myr_rate IS NULL OR usd_myr_rate > 0);

CREATE TABLE IF NOT EXISTS dividends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticker TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'MYR')),
  gross_amount REAL NOT NULL CHECK (gross_amount >= 0),
  tax_amount REAL NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  net_amount REAL NOT NULL CHECK (net_amount >= 0),
  shares REAL CHECK (shares IS NULL OR shares > 0),
  per_share REAL CHECK (per_share IS NULL OR per_share > 0),
  ex_date TEXT,
  pay_date TEXT NOT NULL,
  ts TEXT NOT NULL,
  actor TEXT,
  CHECK (ABS(gross_amount - tax_amount - net_amount) <= 0.02)
);

CREATE INDEX IF NOT EXISTS idx_dividends_ticker_pay_date
ON dividends(ticker, pay_date);

CREATE INDEX IF NOT EXISTS idx_dividends_currency_pay_date
ON dividends(currency, pay_date);

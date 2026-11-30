-- Initial schema. Migrations must remain compatible with the currently deployed Worker.
CREATE TABLE IF NOT EXISTS holdings (
 id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT NOT NULL UNIQUE, yahoo_symbol TEXT,
 name TEXT NOT NULL, asset_type TEXT NOT NULL CHECK (asset_type IN ('equity','etf','mmf')),
 currency TEXT NOT NULL CHECK (currency IN ('USD','MYR')), qty REAL NOT NULL DEFAULT 0 CHECK (qty >= 0),
 avg_cost REAL NOT NULL DEFAULT 0 CHECK (avg_cost >= 0), manual_price REAL,
 vol_class TEXT NOT NULL DEFAULT 'normal' CHECK (vol_class IN ('low','normal','high')), updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS transactions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT NOT NULL,
 side TEXT NOT NULL CHECK (side IN ('buy','sell')), qty REAL NOT NULL CHECK (qty > 0),
 price REAL NOT NULL CHECK (price >= 0), fee REAL NOT NULL DEFAULT 0 CHECK (fee >= 0), ts TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_ticker_ts ON transactions(ticker,ts DESC);
CREATE TABLE IF NOT EXISTS chat_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK (role IN ('user','assistant')), content TEXT NOT NULL, ts TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages(session_id,id DESC);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT OR IGNORE INTO settings(key,value) VALUES ('base_currency','USD'),('cash_usd','0'),('cash_myr','0'),('max_loss_pct','20'),('rr_min','1.5');

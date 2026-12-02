-- Durable per-holding AI review history and source-news snapshots, separate from chat_messages.
CREATE TABLE IF NOT EXISTS holding_ai_analyses (
 id TEXT PRIMARY KEY,
 ticker TEXT NOT NULL,
 created_at TEXT NOT NULL,
 model TEXT NOT NULL,
 report_generated_at TEXT NOT NULL,
 news_retrieved_at TEXT NOT NULL,
 news_snapshot_json TEXT NOT NULL,
 decision_json TEXT,
 analysis_text TEXT NOT NULL,
 created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_holding_ai_analyses_ticker_created
 ON holding_ai_analyses(ticker, created_at DESC);

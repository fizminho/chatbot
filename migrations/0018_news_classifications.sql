CREATE TABLE IF NOT EXISTS news_classifications (
  id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL,
  article_url TEXT NOT NULL,
  title TEXT NOT NULL,
  publisher TEXT,
  published_at TEXT,
  classification_json TEXT NOT NULL,
  classified_at TEXT NOT NULL,
  UNIQUE(ticker, article_url)
);
CREATE INDEX IF NOT EXISTS idx_news_classifications_recent
  ON news_classifications(ticker, classified_at);

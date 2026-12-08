-- Durable per-candidate Daily Losers assessments, so a refresh can render results without
-- re-fetching Yahoo history or recomputing indicators (Workers Free has a 10 ms CPU budget).
CREATE TABLE IF NOT EXISTS loser_assessment_cache (
  market TEXT NOT NULL CHECK (market IN ('US','MY')),
  ticker TEXT NOT NULL,
  session_date TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (market, ticker, session_date)
);
CREATE INDEX IF NOT EXISTS idx_loser_assessment_cache_saved
  ON loser_assessment_cache(saved_at);

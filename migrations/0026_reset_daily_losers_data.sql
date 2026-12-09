-- Reset persisted Daily Losers research data after analysis-pipeline defects.
-- Keep all table definitions, indexes, portfolio data and decision-journal history intact.
-- Child rows must be removed before their referenced journal rows.
DELETE FROM loser_outcome;
DELETE FROM loser_candidate_journal;
DELETE FROM loser_watchlist;
DELETE FROM loser_baseline_queue;
DELETE FROM loser_assessment_cache;

-- Remove only the Daily Losers queue heartbeat; preserve all other settings.
DELETE FROM settings WHERE key = 'loser_queue_heartbeat';

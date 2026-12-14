-- DESTRUCTIVE: clears all application data from the Sembang D1 database.
-- This does not drop tables, indexes, constraints, or Cloudflare's d1_migrations table.
-- Apply only when an intentional full data reset has been approved.
--
-- Delete dependent/child rows before their parent rows.

DELETE FROM decision_outcome;
DELETE FROM decision_journal;

DELETE FROM loser_baseline_queue;
DELETE FROM loser_outcome;
DELETE FROM loser_watchlist;
DELETE FROM loser_candidate_journal;

DELETE FROM holding_ai_analyses;

DELETE FROM transactions;
DELETE FROM dividends;
DELETE FROM cash_movements;

DELETE FROM position_monitoring_history;
DELETE FROM position_trailing_state;
DELETE FROM portfolio_value_history;

DELETE FROM chat_rate_limit_counters;

DELETE FROM holdings;
DELETE FROM instrument_config;
DELETE FROM settings;

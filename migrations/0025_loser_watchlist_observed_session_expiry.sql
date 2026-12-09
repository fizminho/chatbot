-- Give existing active watchlist rows enough calendar room for observed-session expiry.
-- The application expires them after ten actual market sessions; this date is only a stale-data safety bound.
UPDATE loser_watchlist
SET expires_date = date(added_date, '+30 days')
WHERE COALESCE(last_verdict, '') <> 'expired';

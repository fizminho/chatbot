ALTER TABLE position_trailing_state ADD COLUMN highest_high REAL;
ALTER TABLE position_trailing_state ADD COLUMN high_watermark_high_date TEXT;
UPDATE position_trailing_state SET highest_high = highest_close, high_watermark_high_date = high_watermark_date
WHERE highest_high IS NULL;

ALTER TABLE position_trailing_state ADD COLUMN trailing_stop_v2 REAL;

ALTER TABLE position_trailing_state ADD COLUMN initial_risk_per_share_v2 REAL;

ALTER TABLE position_trailing_state ADD COLUMN highest_close_v2 REAL;
ALTER TABLE position_trailing_state ADD COLUMN high_watermark_close_date TEXT;
ALTER TABLE position_trailing_state ADD COLUMN watermark_mode_v2 TEXT NOT NULL DEFAULT 'high';
UPDATE position_trailing_state SET highest_close_v2 = highest_close, high_watermark_close_date = high_watermark_date
WHERE highest_close_v2 IS NULL;

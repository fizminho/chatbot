-- Store the deterministic evidence assessment on each dated monitoring snapshot.
-- Existing rows remain NULL: historical confidence is not reconstructed from incomplete evidence.
ALTER TABLE position_monitoring_history ADD COLUMN evidence_score INTEGER;
ALTER TABLE position_monitoring_history ADD COLUMN evidence_confidence TEXT CHECK (evidence_confidence IS NULL OR evidence_confidence IN ('high','moderate','low'));
ALTER TABLE position_monitoring_history ADD COLUMN evidence_json TEXT;

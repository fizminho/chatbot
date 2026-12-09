-- Cached assessments are reusable only for the exact provider snapshot and policy.
ALTER TABLE loser_assessment_cache ADD COLUMN provider_fingerprint TEXT NOT NULL DEFAULT '';
ALTER TABLE loser_assessment_cache ADD COLUMN policy_version TEXT NOT NULL DEFAULT 'legacy';

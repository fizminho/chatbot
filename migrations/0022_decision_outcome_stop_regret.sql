ALTER TABLE decision_outcome
  ADD COLUMN stop_regret_10 INTEGER
  CHECK (stop_regret_10 IS NULL OR stop_regret_10 IN (0,1));

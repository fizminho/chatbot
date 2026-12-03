-- Track which AI provider generated each saved holding review.
ALTER TABLE holding_ai_analyses ADD COLUMN provider TEXT NOT NULL DEFAULT 'gemini';

ALTER TABLE transactions ADD COLUMN currency TEXT CHECK (currency IN ('USD', 'MYR'));

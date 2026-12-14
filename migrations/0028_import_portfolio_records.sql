-- One-time portfolio reconstruction after the approved D1 data reset.
-- Fees are estimates calculated from the fee schedule supplied by the user.
-- USD fees exclude stamp duty and SST; USD/MYR execution FX was not supplied.
-- Cash is imported as current opening balances, not reconstructed from historical fills.

-- Restore application settings removed by migration 0027.
INSERT OR REPLACE INTO settings(key,value) VALUES
  ('base_currency','USD'),
  ('cash_usd','25'),
  ('cash_myr','3668.75'),
  ('max_loss_pct','20'),
  ('rr_min','1.5');

-- Current open positions. Average costs follow Sembang's weighted-buy-cost
-- convention: buys plus their estimated fees, with sells not changing avg_cost.
INSERT INTO holdings
  (ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,vol_class,updated_at)
VALUES
  ('SPUS','SPUS','SP Funds S&P 500 Sharia Industry Exclusions ETF','etf','USD',0.0997,55.5508718467,'normal','2026-12-14T00:00:00.000Z'),
  ('NVDA','NVDA','NVIDIA Corporation','equity','USD',9,135.3521696667,'high','2026-12-14T00:00:00.000Z'),
  ('0482','0482.KL','MYDCD','equity','MYR',2100,0.5528534381,'normal','2026-12-14T00:00:00.000Z');

-- US trades. Source timestamps were EST (UTC-5), converted to UTC.
-- Fee values are estimates; usd_myr_rate is NULL because no execution FX was supplied.
INSERT INTO transactions(ticker,side,qty,price,fee,ts,currency,usd_myr_rate) VALUES
  ('SPUS','buy',6,55.92,1.118018,'2026-11-07T10:38:59.000Z','USD',NULL),
  ('SPUS','buy',4.4037,56.77,1.0832243111,'2026-11-13T15:33:38.000Z','USD',NULL),
  ('NVDA','buy',3,156.42,1.149009,'2026-11-17T01:29:29.000Z','USD',NULL),
  ('SPUS','buy',4.696,53.236394,1.084102088,'2026-11-20T15:30:59.000Z','USD',NULL),
  ('NVDA','buy',3,132.70,1.119009,'2026-12-08T10:29:27.000Z','USD',NULL),
  ('NVDA','sell',3,130.00,1.139009,'2026-12-08T15:55:08.000Z','USD',NULL),
  ('NVDA','buy',6,125.56,1.238018,'2026-12-10T21:34:30.000Z','USD',NULL),
  ('SPUS','sell',15,52.16,1.30116244,'2026-12-10T22:04:48.000Z','USD',NULL);

-- Bursa trades. Source timestamps were MYT (UTC+8), converted to UTC.
INSERT INTO transactions(ticker,side,qty,price,fee,ts,currency,usd_myr_rate) VALUES
  ('0482','buy',2000,0.480,4.86424,'2026-11-17T01:16:44.000Z','MYR',NULL),
  ('0482','buy',2000,0.415,4.77892,'2026-11-17T03:59:55.000Z','MYR',NULL),
  ('0482','sell',4000,0.500,6.53600,'2026-11-18T01:23:32.000Z','MYR',NULL),
  ('0482','buy',2000,0.515,5.90852,'2026-11-20T01:48:46.000Z','MYR',NULL),
  ('0482','sell',2000,0.510,5.90528,'2026-11-21T07:52:29.000Z','MYR',NULL),
  ('0482','buy',2100,0.550,5.99222,'2026-11-24T01:28:34.000Z','MYR',NULL);

-- SKACAP was fully sold. Keep its trade history but do not recreate a holding.
INSERT INTO transactions(ticker,side,qty,price,fee,ts,currency,usd_myr_rate) VALUES
  ('0480','buy',2900,0.390,5.973644,'2026-11-24T07:07:51.000Z','MYR',NULL),
  ('0480','sell',2900,0.395,5.989142,'2026-12-04T08:33:25.000Z','MYR',NULL);

-- Current wallet snapshots only. Historical fills are not replayed into cash.
INSERT INTO cash_movements(currency,movement_type,amount,description,ts) VALUES
  ('USD','opening_balance',25,'User-confirmed current USD cash balance imported after data reset','2026-12-14T00:00:00.000Z'),
  ('MYR','opening_balance',3668.75,'User-confirmed current MYR cash balance imported after data reset','2026-12-14T00:00:00.000Z');

-- Restore instrument-specific settings cleared by migration 0027.
INSERT OR REPLACE INTO instrument_config
  (ticker,asset_type,sellable,lot_size,fractional,min_order_value,strategy,notes,updated_at)
VALUES
  ('18003765.FD','mmf',0,NULL,0,NULL,'income',
   'Money-market fund; not sellable through the Sembang trade workflow.',
   '2026-12-14T00:00:00.000Z'),
  ('SPUS','etf',1,0.0001,1,0.01,'unknown',
   'Fractional increment and minimum order value confirmed for the existing broker setup.',
   '2026-12-14T00:00:00.000Z');

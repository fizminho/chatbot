# Phase 5: backtest, calibrate and decide

**Status: harness implemented; empirical run pending a real historical dataset. V2 remains shadow-only.**

## Delivered

- Offline Node 22 runner in `scripts/backtest/`, excluded from the Worker bundle.
- Explicit Yahoo history download; current exchange-local daily candles are excluded; no network fetch in CI.
- Production TypeScript V1/V2 calculations loaded by the runner, not reimplemented.
- Eight-year historical window with 2020/2022 stress slices, plus chronological 60/20/20 calibration, validation and untouched hold-out split.
- Calibration restricted to one global `rel_strength` weight multiplier (0.75, 1.0, 1.25) from §4.5, selected on A only; all other weights and the 20% max-loss cap stay fixed.
- Four-way comparison: V1, V2, buy-and-hold and close-above-SMA200.
- Next-session-open execution, gap-aware slippage, stop/TP1 handling, terminal liquidation and Moomoo fee estimates.
- Native-currency per-symbol sleeves; no silent USD/MYR aggregation.
- Trade summary, IID bootstrap lower bound, drawdown, CAGR/MAR, time-in-market, flip rate, stop-out regret, defensive follow-through and conviction summaries.
- TypeScript and independent Python reference tests for statistical calculations.

## Limitations

- The current example universe is not point-in-time; survivorship bias remains.
- Yahoo Finance is unofficial. Adjusted OHLC uses the adjusted-close factor and does not create a separate dividend ledger.
- Current Moomoo MY fee settings are applied historically. Historical broker fee schedules are not reconstructed.
- V1 volatility class is fixed at normal and the live D1 trailing-state history is not replayed.
- The V2 engine is position-based; a one-lot probe is used to evaluate a flat ticker in the research adapter.
- Historical news is not reconstructed. Missing news remains null and blocks V2 add-candidate qualification.
- IID bootstrap does not preserve serial or cross-sectional dependence.
- No result is valid until a real dataset is fetched or supplied and its manifest is retained.

## Acceptance

See `docs/DECISION_V2_EVALUATION.md`. No V2 authority switch is part of Phase 5. The recommendation stays shadow-only until the untouched hold-out passes the brief's criteria.

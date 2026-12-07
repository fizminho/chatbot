# Decision Engine v2 validation notes

**Status: V2 is activated in production by explicit operator decision. Live validation remains incomplete; this is an early rollout, not an evidence-backed performance upgrade.**

## Scope and safety

Decision Engine v2 is deterministic and is active for eligible user-facing management action labels through the V2-to-legacy mapping. Existing hard safety overrides remain in force. V1 is retained in the journal as a same-date comparison and rollback reference. Mature positions with standard-history mode, at least 60 valid daily bars and a valid V2 structural stop now use V2 structural stops/targets and the V2 high-watermark trailing stop for management, exit planning, portfolio risk and sizing. Short-history, IPO-discovery and incomplete-market cases retain the V1 provisional fallback. V1 trailing state remains maintained for comparison/rollback, not as the active mature-position authority. The V2 score is bounded research evidence, **not a probability of profit**. V2 level activation does not imply a proven predictive edge or improved returns. The application remains read-only: no order placement or broker execution is introduced.

The remaining operational flags are:

- `LOSERS_PIPELINE_V2=on` (Daily Losers v2 research; `off` is the kill switch)
- `LOSERS_AUTO_VOLATILITY=on` (`off` is the kill switch)

Decision Engine v2 and Accounting V2 are unconditional; their former flags have been removed.

The operator chose early activation before the multi-week validation gates were met. Keep V1 calculations and journal comparison available for rollback and review. This is an early rollout, not evidence that V2 improves outcomes.

## Documented defaults

The implementation uses the initial defaults from the Agent Improvement Brief v2:

- Regime: at least 40 bars; ADX(14) ≥ 25 with positive/negative SMA20 slope and close relative to SMA60 for trend; ADX(14) < 20 and BB-width percentile ≤ 40 for range; otherwise transition/unknown.
- Regime confirmation: two consecutive daily closes.
- Decision score: normalised to [-1, +1], using available feature weights only. Missing features reduce coverage; they are not silently treated as zero.
- Conviction: score magnitude × feature coverage × family agreement; coverage below 0.6 caps conviction at low.
- Defensive escalation: immediate for hard gates; score ≤ -0.45 once or ≤ -0.25 on two consecutive snapshots.
- De-escalation: two clean snapshots above the prior action threshold plus the recovery buffer, with no active gate.
- Add-candidate: all entry-quality conditions must pass, including score ≥ 0.45, coverage ≥ 0.7, structural net reward/risk ≥ 2, pullback/breakout quality, stop distance ≤ 3 ATR, non-negative relative strength, complete combined-NAV/risk evidence, no event window and no negative material news. Two consecutive qualifying snapshots are required.
- Daily Losers: provider lists are discovery only. Deterministic hard filters, drop-cause, trend/stabilisation, news evidence and journal baseline govern the shadow verdict. Zero qualifying candidates is valid.

These are documented starting hypotheses, **not backtested or calibrated thresholds**. No claim of predictive edge or profit probability is made.

## What is tested

- Phase 0: eight deterministic `computeReport` golden scenarios protect existing report fields.
- Phase 2: indicator and regime unit tests plus independent Python reference tests.
- Phase 3: structural bracket, tick and trailing-stop invariants plus Python reference tests.
- Phase 4: hard-gate precedence, score/coverage, event and FX/news blocking, thesis handling, hysteresis and action mapping, with independent Python reference tests.
- Phase 4b: synthetic Daily Losers drop-cause and stabilisation scenarios, liquidity/data gates, verdict mapping, basket sizing, journal idempotency, outcome backfill boundaries and deterministic shortlist behaviour.
- Phase 5: committed scenario fixtures cover steady uptrend, steady downtrend, sideways range, gap-down on high volume, capitulation then bounce and price hovering around a decision threshold. Behavioural tests cover threshold hysteresis, hard-gate precedence, complete legacy mapping, news non-upgrade and date-bounded replay.

The Vitest and Python suites remain separate CI steps; the Validate workflow runs both. CI also runs the TypeScript build, browser syntax check, dependency audit and Wrangler dry-run.

## Live journal review

The Phase 1 `decision_journal` upserts are idempotent for both `decision_v1` and `decision_v2.0`. The V2 action is mapped to the user-facing management label for eligible positions; the legacy V1 row remains available for same-date comparison. The `decision_outcome` backfill is also implemented: the weekday portfolio snapshot runs it after the normal report refresh, and the protected `POST /api/decision-outcomes/backfill` endpoint can trigger a bounded measurement-only run. It reads cached Yahoo daily candles only, selects at most 12 ticker groups and processes at most 50 journal rows per run. It records completed 5/20/60-trading-bar forward returns, MAE/MFE and stop/TP hits; horizons without enough future bars remain unresolved.

`GET /api/decision-outcomes/readiness` reports cache and horizon readiness. `GET /api/decision-outcomes/evaluation` reports outcomes separately for `decision_v1` and `decision_v2.0`, paired same-date action comparisons (v1 `action` versus v2 `legacy_action`), and consecutive per-ticker action flip rates. These metrics are descriptive observations, not predictions or evidence of a profitable edge.

The implementation is present in the repository, but GitHub CI and Wrangler dry-run do not prove that the production Worker, cron trigger or D1 migration are active. Verify the deployed Worker and confirm that the endpoints return live journal data before treating the observation period as started. Missing cache candles or incomplete horizons remain unavailable and are not treated as zero risk or zero return.

The live comparison must use the server-side decision journal and Daily Losers `in_pool` baseline, not synthetic fixtures or local browser storage.

Review for several weeks before considering a switch:

1. Compare v1 and v2 action changes and decision flip rate.
2. Check that hard gates remain unchanged and always outrank scores/news.
3. Review cases where v2 is more or less defensive than v1.
4. For Daily Losers, compare each verdict/drop-cause bucket with the filtered-decliner `in_pool` baseline at the supported 5/10/20-session horizons. Do not display bucket statistics with fewer than 30 resolved samples.
5. Record missing data as unavailable; do not interpret missing benchmark, news, FX or candles as zero risk.

## Phase 5 decision

The test and replay additions do not substitute for several weeks of live observations. The Decision Engine and Daily Losers v2 were only recently integrated into the journal workflow, so the required observation window and stable outcome sample are not yet established.

**Rollout status: active, with validation caveat.** On 2026-12-05 the operator explicitly chose to activate V2 before the multi-week review criteria were met. Current evidence remains insufficient to claim improved outcomes or a predictive edge. Continue collecting the V1/V2 journal comparisons, preserve hard-gate tests, and revert the release if runtime defects or clearly worse decisions appear (there is no runtime shadow switch).

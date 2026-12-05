# Historical Simulator: point-in-time technical replay (Phase 2)

Phase 2 adds a historical technical timeline to the price-only simulator.

## Method
- Reuses production `calculateIndicatorsV2`, `classifyRegime`, `calculateV2Features` and `calculateDecisionScore`.
- For every selected session, calculations receive only the candle prefix ending on that session.
- Pre-entry candles are retained as warm-up history and for the previous-session regime confirmation.
- Regime confirmation uses the immediately preceding session's raw regime input, preserving the existing two-consecutive-session confirmation rule.
- The technical score uses the existing feature weights but has no historical portfolio, news or event inputs. Missing features lower coverage.
- Output includes regime, candidate regime, confirmation, partial technical score, coverage, conviction, RSI, ADX, SMA60, MACD histogram and volume ratio.

## Not a full historical Sembang decision
The current Decision Engine requires portfolio exposure and completeness, management/stop status, projected add risk, strategy, news and event evidence. Those are not reconstructed here. Therefore the replay never emits ADD_CANDIDATE, HOLD, REDUCE_RISK or another full decision action. The technical posture is descriptive only and is not a probability.

## Data limits
- Up to 260 trading sessions per replay.
- One ticker's existing Yahoo daily history/cache is used; no benchmark fetch is added.
- Relative strength remains unavailable unless benchmark history is supplied in a future phase.
- Price-only simulation still excludes fees, taxes, dividends, interest and historical FX.
- Historical news, fundamentals, event dates and portfolio composition are not point-in-time replayed.

## Validation
Vitest and Python reference tests mutate candles after an as-of date and assert that the earlier snapshots do not change.

# Historical Simulator: price replay and point-in-time technical timeline

## Price simulation method
- Entry and exit are exact completed trading-session closes.
- Hypothetical capital and ending value use entry close and exit close respectively.
- Trading intervals are the number of close-to-close steps between entry and exit. A period with 20 dated candles has 19 intervals.
- MFE, MAE, highest price, lowest price and peak-to-trough drawdown start **after the entry close**. The entry session's intraday High and Low are excluded because they occurred before the hypothetical fill.
- Excursions use subsequent daily High/Low values. Daily OHLC does not reveal whether a session's High or Low occurred first, so drawdown compares each day's Low with the peak carried from the prior session before updating the peak with that day's High. This is a conservative daily-bar approximation, not an intraday path reconstruction.
- Price-only results exclude broker fees, taxes, dividends, interest and historical FX.

## Point-in-time technical replay
- Reuses production `calculateIndicatorsV2`, `classifyRegime`, `calculateV2Features` and `calculateDecisionScore`.
- For every selected session, calculations receive only the candle prefix ending on that session.
- Pre-entry candles are retained as warm-up history and for the previous-session regime confirmation.
- The technical timeline includes a snapshot for the entry-date close. Its count is therefore one greater than the close-to-close trading interval count.
- The technical score uses existing feature weights but has no historical portfolio, news or event inputs. Missing features lower coverage.
- Output includes regime, candidate regime, confirmation, partial technical score, coverage, conviction, RSI, ADX, SMA60, MACD histogram and volume ratio.

## Not a full historical Sembang decision
The current Decision Engine requires portfolio exposure and completeness, management/stop status, projected add risk, strategy, news and event evidence. Those are not reconstructed here. Therefore the replay never emits ADD_CANDIDATE, HOLD, REDUCE_RISK or another full decision action. The technical posture is descriptive only and is not a probability.

## Data limits
- Up to 260 trading sessions per replay.
- One ticker's existing Yahoo daily history/cache is used; no benchmark fetch is added.
- Relative strength remains unavailable unless benchmark history is supplied in a future phase.
- Historical news, fundamentals, event dates and portfolio composition are not point-in-time replayed.

## Validation
Vitest and Python reference tests mutate candles after an as-of date and assert that the earlier snapshots do not change. Regression tests also ensure the entry-session intraday High/Low cannot affect post-entry excursions.

import { describe, expect, it } from "vitest";
import type { Candle } from "../../src/calc/indicators";
import { calculateIndicatorsV2 } from "../../src/calc/indicators-v2";
import { classifyRegime, regimeInputFromIndicators } from "../../src/calc/regime";
import { calculateV2Features } from "../../src/calc/features";
import { calculateBracketV2 } from "../../src/calc/brackets-v2";
import { decidePosition } from "../../src/calc/decision";
import { applyDecisionHysteresis } from "../../src/calc/decision/transition";
import type { DecisionHistory, DecisionInput } from "../../src/calc/decision/types";
import { decisionScenarios } from "../fixtures/decision-scenarios";

function replayAt(source: Candle[], index: number, previousDecisions: DecisionHistory[] = []) {
  const decisionDate = source[index]?.date;
  if (!decisionDate) throw new Error("Replay fixture requires dated candles.");

  // This is the replay boundary: only completed candles on or before the decision date
  // may enter any indicator, regime, bracket, feature or decision calculation.
  const eligibleCandles = source.filter(candle => !!candle.date && candle.date <= decisionDate);
  const previousCandles = eligibleCandles.slice(0, -1);
  const indicators = calculateIndicatorsV2(eligibleCandles);
  const previousIndicators = previousCandles.length ? calculateIndicatorsV2(previousCandles) : null;
  const regime = classifyRegime(
    regimeInputFromIndicators(indicators),
    previousIndicators ? regimeInputFromIndicators(previousIndicators) : null,
  ).regime;
  const bracketV2 = calculateBracketV2({
    assetType: "equity",
    currency: "USD",
    market: "US_NMS",
    last: indicators.close,
    averageCost: (indicators.close ?? 1) * 0.95,
    atr14: indicators.atr14,
    swingLow20: indicators.donchian20.low,
    candles: eligibleCandles,
    indicatorsV2: indicators,
    regime,
  });
  const features = indicators.close === null ? null : calculateV2Features({
    indicators,
    regime,
    stopLoss: bracketV2.stopLoss,
    riskReward1: bracketV2.riskReward1,
  });

  const input: DecisionInput = {
    ticker: "SCENARIO",
    asOfDate: decisionDate,
    quantity: 10,
    close: indicators.close,
    stopLoss: bracketV2.stopLoss,
    freshness: "fresh",
    managementStatus: "monitor",
    analysisMode: eligibleCandles.length >= 60 ? "standard" : "limited_history",
    barsAvailable: indicators.barsAvailable,
    strategy: "trend",
    regime,
    indicators,
    features,
    bracketV2,
    combinedNavComplete: true,
    combinedWeightPct: 10,
    aggregateStopExposurePct: 2,
    projectedAddQuantity: 1,
    projectedCombinedWeightPct: 11,
    projectedStopExposurePct: 2.1,
    riskContributionRank: 3,
    nextEventDate: null,
    negativeMaterialNews: false,
    previousDecisions,
  };
  return { indicators, regime, decision: decidePosition(input) };
}

describe("Phase 5 decision validation scenarios", () => {
  it("keeps all six committed candle scenarios valid and deterministic", () => {
    for (const [name, candles] of Object.entries(decisionScenarios)) {
      const snapshot = calculateIndicatorsV2(candles);
      expect(snapshot.barsAvailable, name).toBe(candles.length);
      const numericValues = [
        snapshot.close, snapshot.sma60, snapshot.atr14, snapshot.rsi14, snapshot.adx14,
        snapshot.macd.line, snapshot.macd.signal, snapshot.macd.histogram,
        snapshot.sma20SlopeAtr, snapshot.distanceSma20Atr, snapshot.distanceSma60Atr,
        snapshot.atrPctPercentile, snapshot.bbWidthPercentile,
        snapshot.donchian20.high, snapshot.donchian20.low, snapshot.donchian20.position,
        snapshot.donchian55.high, snapshot.donchian55.low, snapshot.donchian55.position,
        snapshot.volumeRatio, snapshot.upVolume20, snapshot.downVolume20,
        snapshot.upDownVolumeRatio, snapshot.high52Week, snapshot.low52Week,
        snapshot.relativeStrength60, snapshot.medianAbsGapPct, snapshot.p95AbsGapPct,
      ];
      expect(numericValues.every(value => value === null || Number.isFinite(value)), name).toBe(true);
    }
  });

  it("distinguishes steady trend-up and trend-down regimes after two closes", () => {
    const up = decisionScenarios.steadyUptrend;
    const upCurrent = calculateIndicatorsV2(up);
    const upPrevious = calculateIndicatorsV2(up.slice(0, -1));
    expect(classifyRegime(regimeInputFromIndicators(upCurrent), regimeInputFromIndicators(upPrevious)).regime)
      .toBe("TREND_UP");

    const down = decisionScenarios.steadyDowntrend;
    const downCurrent = calculateIndicatorsV2(down);
    const downPrevious = calculateIndicatorsV2(down.slice(0, -1));
    expect(classifyRegime(regimeInputFromIndicators(downCurrent), regimeInputFromIndicators(downPrevious)).regime)
      .toBe("TREND_DOWN");
  });

  it("captures a gap-down on high volume and a capitulation-then-bounce shape", () => {
    const gap = decisionScenarios.gapDownHighVolume;
    const priorClose = gap[gap.length - 2].close;
    const lastGap = gap[gap.length - 1];
    expect(lastGap.open).toBeLessThan(priorClose * 0.92);
    expect(lastGap.volume).toBeGreaterThan(3_000);

    const bounce = decisionScenarios.capitulationThenBounce;
    const capitulation = bounce.slice(140, 145);
    expect(Math.max(...capitulation.map(candle => candle.volume ?? 0))).toBeGreaterThan(4_000);
    expect(bounce[bounce.length - 1].close).toBeGreaterThan(bounce[144].close);
    expect(bounce[bounce.length - 1].volume).toBeLessThan(Math.max(...capitulation.map(candle => candle.volume ?? 0)));
  });

  it("does not flip a decision while price hovers around the defensive threshold", () => {
    const candles = decisionScenarios.thresholdHover;
    let history: DecisionHistory[] = [{
      action: "HOLD", score: -0.2, asOfDate: candles[0].date!,
      hasActiveGate: false,
    }];
    const actions: string[] = [];
    for (let index = 1; index < 9; index++) {
      const score = candles[index].close < 100 ? -0.26 : -0.24;
      const candidate = score <= -0.25 ? "TRIM_REVIEW" : "HOLD";
      const transition = applyDecisionHysteresis({
        candidate,
        score,
        entryQualityMet: false,
        forcedByGate: false,
        previousDecisions: history,
      });
      actions.push(transition.action);
      history = [{
        action: transition.action,
        score,
        asOfDate: candles[index].date!,
        hasActiveGate: false,
      }];
    }
    expect(actions).toEqual(Array(8).fill("HOLD"));
  });

  it("replays each decision using only candles available on that date", () => {
    const fullSeries = decisionScenarios.capitulationThenBounce;
    for (const index of [60, 80, 120, 140, 145, 150]) {
      const replayedWithFuturePresent = replayAt(fullSeries, index);
      const replayedFromTruncatedSeries = replayAt(fullSeries.slice(0, index + 1), index);
      expect({
        asOfDate: replayedWithFuturePresent.decision.asOfDate,
        action: replayedWithFuturePresent.decision.action,
        score: replayedWithFuturePresent.decision.score,
        regime: replayedWithFuturePresent.decision.regime,
        close: replayedWithFuturePresent.indicators.close,
        barsAvailable: replayedWithFuturePresent.indicators.barsAvailable,
      }).toEqual({
        asOfDate: replayedFromTruncatedSeries.decision.asOfDate,
        action: replayedFromTruncatedSeries.decision.action,
        score: replayedFromTruncatedSeries.decision.score,
        regime: replayedFromTruncatedSeries.decision.regime,
        close: replayedFromTruncatedSeries.indicators.close,
        barsAvailable: replayedFromTruncatedSeries.indicators.barsAvailable,
      });
      expect(replayedWithFuturePresent.indicators.barsAvailable).toBe(index + 1);
    }
  });

  it("discloses that Decision v2 thresholds are defaults, not backtested, in the shadow panel", async () => {
    const { formatDecisionV2ShadowPanel } = await import("../../src/calc/decision/format");
    const report = {
      positions: [{
        decisionV2: {
          ticker: "TEST", action: "HOLD", score: 0.2, conviction: "low", coverage: 0.5,
          regime: "TRANSITION", transition: "unchanged", gatesTriggered: [], dataQualityFlags: [],
          drivers: [], counterEvidence: [], invalidation: { level: null, basis: "test" }, nextReview: "next close",
        },
      }],
      actionQueue: [],
    } as never;
    const panel = formatDecisionV2ShadowPanel(report);
    expect(panel).toContain("not backtested or calibrated");
    expect(panel).toContain("not evidence of predictive edge");
  });

});

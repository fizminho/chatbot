import { describe, expect, it } from "vitest";
import { calculateIndicatorsV2 } from "../src/calc/indicators-v2";
import { calculateV2Features } from "../src/calc/features";
import type { IndicatorSnapshotV2 } from "../src/calc/indicators-v2";
import { DEFAULT_FEATURE_WEIGHTS } from "../src/calc/weights";

const bars = Array.from({ length: 260 }, (_, index) => {
  const close = 100 + index;
  return { open: index === 0 ? close : close - 1, high: close + 1, low: close - 1, close, volume: 100 };
});
const base = calculateIndicatorsV2(bars);

describe("regime-aware v2 feature families", () => {
  it("keeps each regime weight table bounded to one total unit", () => {
    for (const weights of Object.values(DEFAULT_FEATURE_WEIGHTS)) {
      expect(Object.values(weights).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
    }
  });

  it("interprets RSI as trend momentum or range mean reversion, not a universal vote", () => {
    const upPullback = calculateV2Features({ indicators: { ...base, rsi14: 45 }, regime: "TREND_UP", stopLoss: 300, riskReward1: 1.5 });
    const upOverbought = calculateV2Features({ indicators: { ...base, rsi14: 90 }, regime: "TREND_UP", stopLoss: 300, riskReward1: 1.5 });
    const downOversold = calculateV2Features({ indicators: { ...base, rsi14: 20 }, regime: "TREND_DOWN", stopLoss: 300, riskReward1: 1.5 });
    const rangeOversold = calculateV2Features({ indicators: { ...base, rsi14: 20 }, regime: "RANGE", stopLoss: 300, riskReward1: 1.5 });
    expect(upPullback.values.momentum_rsi).toBeCloseTo(0.375);
    expect(upOverbought.values.momentum_rsi).toBe(0.5);
    expect(upOverbought.values.momentum_rsi).toBeGreaterThan(0);
    expect(downOversold.values.momentum_rsi).toBeLessThan(0);
    expect(rangeOversold.values.momentum_rsi).toBe(1);
  });

  it("uses directional volume when available and neutral zero when volume is missing", () => {
    expect(calculateV2Features({ indicators: base, regime: "TREND_UP", stopLoss: 300, riskReward1: 2 }).values.volume_conf).toBe(1);
    expect(calculateV2Features({
      indicators: { ...base, volumeAvailable: false, upVolume20: null, downVolume20: null },
      regime: "TREND_UP", stopLoss: 300, riskReward1: 2,
    }).values.volume_conf).toBe(0);
  });

  it("caps correlated trend features at their combined family weight", () => {
    const saturated: IndicatorSnapshotV2 = {
      ...base, distanceSma60Atr: 10, sma20SlopeAtr: 1, donchian20: { ...base.donchian20, position: 1 },
    };
    const features = calculateV2Features({ indicators: saturated, regime: "TREND_UP", stopLoss: 300, riskReward1: 2 });
    expect(features.families.trend.weight).toBeCloseTo(0.45);
    expect(features.families.trend.contribution).toBeCloseTo(0.45);
    expect(features.researchComposite).not.toBeNull();
    expect(features.researchComposite!).toBeLessThanOrEqual(1);
  });

  it("limits news contribution to plus or minus 0.15 and maps risk/reward room", () => {
    const features = calculateV2Features({
      indicators: base, regime: "TREND_UP", stopLoss: base.close! - base.atr14! * 0.5,
      riskReward1: 0.5, newsSignal: 0.8,
    });
    expect(features.values.news).toBe(0.15);
    expect(features.values.risk_room).toBe(-1);
    expect(features.values.reward_room).toBe(-1);
  });

  it("returns null rather than inventing missing features or a score for UNKNOWN regime", () => {
    const features = calculateV2Features({
      indicators: { ...base, rsi14: null, relativeStrength60: null, upDownVolumeRatio: null, volumeAvailable: false, upVolume20: null, downVolume20: null },
      regime: "UNKNOWN", stopLoss: null, riskReward1: null,
    });
    expect(features.values.momentum_rsi).toBeNull();
    expect(features.values.rel_strength).toBeNull();
    expect(features.values.volume_conf).toBe(0);
    expect(features.values.risk_room).toBeNull();
    expect(features.researchComposite).toBeNull();
    expect(features.weightCoverage).toBe(0);
  });
});

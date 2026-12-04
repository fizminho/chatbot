import { describe, expect, it } from "vitest";
import { classifyRegime, type RegimeInput } from "../src/calc/regime";

const trendUp: RegimeInput = {
  barsAvailable: 80, adx14: 30, sma20SlopeAtr: 0.2, close: 110, sma60: 100,
  bbWidthPercentile: 55, atrPctPercentile: 90,
};

describe("two-close market regime classifier", () => {
  it("confirms a trend only when two consecutive closes agree", () => {
    const first = classifyRegime(trendUp);
    expect(first).toMatchObject({ regime: "UNKNOWN", candidate: "TREND_UP", confirmed: false, highVol: true });
    const second = classifyRegime(trendUp, trendUp);
    expect(second).toMatchObject({ regime: "TREND_UP", candidate: "TREND_UP", confirmed: true, highVol: true });
  });

  it("holds the prior regime while a new candidate awaits confirmation", () => {
    const range: RegimeInput = { ...trendUp, adx14: 15, sma20SlopeAtr: 0.01, bbWidthPercentile: 30, atrPctPercentile: 40 };
    expect(classifyRegime(trendUp, range)).toMatchObject({
      regime: "RANGE", candidate: "TREND_UP", previousCandidate: "RANGE", confirmed: false, highVol: false,
    });
  });

  it("classifies downtrend and transition conditions", () => {
    const down = { ...trendUp, sma20SlopeAtr: -0.2, close: 90 };
    expect(classifyRegime(down, down).regime).toBe("TREND_DOWN");
    const transition = { ...trendUp, adx14: 22, sma20SlopeAtr: 0, bbWidthPercentile: 70 };
    expect(classifyRegime(transition, transition).regime).toBe("TRANSITION");
  });

  it("returns UNKNOWN below 40 bars and keeps high volatility unknown when its percentile is missing", () => {
    const short = { ...trendUp, barsAvailable: 39, atrPctPercentile: null };
    expect(classifyRegime(short, short)).toMatchObject({ regime: "UNKNOWN", candidate: "UNKNOWN", confirmed: false, highVol: null });
  });
});

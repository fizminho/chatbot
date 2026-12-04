import { describe, expect, it } from "vitest";
import { calculateBracketV2 } from "../src/calc/brackets-v2";
import type { BracketV2Input } from "../src/calc/brackets-v2";

const base: BracketV2Input = {
  assetType: "equity", currency: "MYR", last: 100, averageCost: 100, quantity: 100,
  atr14: 2, volatilityClass: "normal", regime: "TREND_UP", swingLow20: 90,
  swingHighs60: [105, 110], donchian55High: 108, high52Week: 120,
  priorHigh20: 99, priorLow20: 90, p95AbsGapPct: 1,
};

describe("shadow v2 structure/ATR bracket", () => {
  it("chooses the tighter ATR/structure stop, buffers the overnight gap and rounds by price band", () => {
    const result = calculateBracketV2(base);
    expect(result).toMatchObject({
      status: "ready", stopLoss: 94.5, stopBasis: "atr", gapBuffer: 0.5,
      takeProfit1: 105, takeProfit2: 108, targetMethod: "structure",
      target2Method: "structure", tickSizeStop: 0.02, tickSizeTp1: 0.1,
    });
    expect(result.riskReward1).toBeCloseTo(5 / 5.5);
    expect(result.breakevenWinRate).toBeCloseTo(1 / (1 + 5 / 5.5));
    expect(result.breakevenWinRateNet).not.toBeNull();
    expect(result.addCandidateEligible).toBe(false);
  });

  it("falls back to structure when the tighter candidate leaves less than one ATR room", () => {
    const result = calculateBracketV2({
      ...base, atr14: 10, volatilityClass: "low", confirmedHigherLow: 95,
      swingLow20: 80, swingHighs60: [], donchian55High: null, high52Week: null,
      priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
    });
    expect(result.stopLoss).toBe(92.5);
    expect(result.stopBasis).toBe("structure");
    expect(result.gapBuffer).toBeNull();
  });

  it("applies the 20 percent loss cap as a safety rail and detects an already breached cap", () => {
    const capped = calculateBracketV2({
      ...base, atr14: 10, swingLow20: 50, swingHighs60: [110], donchian55High: 115,
      high52Week: 120, priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
    });
    expect(capped.stopLoss).toBe(80);
    expect(capped.stopBasis).toBe("loss_cap");
    const breached = calculateBracketV2({
      ...base, last: 50, averageCost: 100, atr14: 2, swingLow20: 40,
      swingHighs60: [55], donchian55High: 60, high52Week: 70,
      priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
    });
    expect(breached.status).toBe("loss_cap_breached");
    expect(breached.stopLoss).toBeNull();
  });

  it("marks a nearby resistance as no clean target instead of forcing a 1R target", () => {
    const result = calculateBracketV2({
      ...base, swingHighs60: [102], donchian55High: null, high52Week: null,
      priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
    });
    expect(result.status).toBe("no_clean_target");
    expect(result.takeProfit1).toBeNull();
  });

  it("uses square-root-of-time projections when no structure target exists", () => {
    const result = calculateBracketV2({
      ...base, swingHighs60: [], donchian55High: null, high52Week: null,
      priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
    });
    expect(result.targetMethod).toBe("volatility_projection");
    expect(result.target2Method).toBe("volatility_projection");
    expect(result.takeProfit1).toBe(109);
    expect(result.takeProfit2).toBe(114.4);
  });

  it("uses measured moves and requires either 2R or a 30-sample hit-rate edge for ADD_CANDIDATE", () => {
    const measured = calculateBracketV2({
      ...base, swingHighs60: [], donchian55High: null, high52Week: null,
      priorHigh20: 99, priorLow20: 90, p95AbsGapPct: null,
    });
    expect(measured.targetMethod).toBe("measured_move");
    expect(measured.takeProfit1).toBe(109);
    const supported = calculateBracketV2({
      ...base, swingHighs60: [105], donchian55High: null, high52Week: null,
      priorHigh20: null, priorLow20: null, p95AbsGapPct: null,
      empiricalHitRate: 0.9, empiricalSamples: 30,
    });
    expect(supported.addCandidateEligible).toBe(true);
  });

  it("withholds v2 brackets for OTC securities without an exchange-specific tick rule", () => {
    const result = calculateBracketV2({
      ...base, currency: "USD", exchange: "US_OTC",
    });
    expect(result.status).toBe("insufficient_data");
    expect(result.stopLoss).toBeNull();
  });

  it("keeps money-market funds outside the trading bracket", () => {
    expect(calculateBracketV2({ ...base, assetType: "mmf" }).status).toBe("cash_equivalent");
  });
});

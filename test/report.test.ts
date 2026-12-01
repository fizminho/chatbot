import { describe, expect, it } from "vitest";
import { computeReport, type ComputeReportInput } from "../src/calc/report";
import { calculateBracket } from "../src/calc/brackets";
import { calculateIndicators } from "../src/calc/indicators";

const candles = Array.from({ length: 80 }, (_, index) => ({
  high: 100 + index * 0.2 + 1,
  low: 100 + index * 0.2 - 1,
  close: 100 + index * 0.2,
}));
const indicators = calculateIndicators(candles);
const bracket = calculateBracket({
  assetType: "equity", currency: "USD", last: 115.8, averageCost: 100,
  volatilityClass: "normal", atr14: indicators.atr14, swingLow20: indicators.swing20.low,
  bollingerUpper20: indicators.bollinger20.upper, sma30: indicators.sma[30], high52Week: null,
});
const base: ComputeReportInput = {
  generatedAt: "2026-12-01T00:00:00.000Z",
  positions: [
    { ticker: "AAA", currency: "USD", qty: 2, avgCost: 100, marketPrice: 115.8,
      assetType: "equity", source: "yahoo", asOf: "2026-11-30", exchangeTimezone: "America/New_York", bracket, indicators },
    { ticker: "MMF", currency: "MYR", qty: 100, avgCost: 1, marketPrice: 1.01,
      assetType: "mmf", source: "manual", asOf: null, exchangeTimezone: null,
      bracket: calculateBracket({ assetType: "mmf", currency: "MYR", last: 1.01, averageCost: 1,
        volatilityClass: "low", atr14: null, swingLow20: null, bollingerUpper20: null, sma30: null, high52Week: null }),
      indicators: null },
    { ticker: "BBB", currency: "MYR", qty: 10, avgCost: 5, marketPrice: null,
      assetType: "equity", source: "unavailable", asOf: null, exchangeTimezone: "Asia/Kuala_Lumpur",
      bracket: calculateBracket({ assetType: "equity", currency: "MYR", last: null, averageCost: 5,
        volatilityClass: "normal", atr14: null, swingLow20: null, bollingerUpper20: null, sma30: null, high52Week: null }),
      indicators: null },
  ],
  cash: [{ currency: "USD", amount: 20 }, { currency: "MYR", amount: 5 }],
  trades: [],
};

describe("computeReport deterministic orchestration", () => {
  it("returns structured position metrics, native-currency totals, brackets, advice and risk", () => {
    const report = computeReport(base);
    expect(report.generatedAt).toBe(base.generatedAt);
    expect(report.positions).toHaveLength(3);
    expect(report.positions[0].portfolio.marketValue).toBeCloseTo(231.6);
    expect(report.positions[0].management.status).not.toBe("insufficient_data");
    expect(report.currencies.find(c => c.currency === "USD")?.totalValue).toBeCloseTo(251.6);
    expect(report.currencies.find(c => c.currency === "MYR")?.totalValue).toBeNull();
    expect(report.risk.find(c => c.currency === "MYR")?.incompleteTickers).toContain("BBB");
  });

  it("includes an advisory stop protection review without changing the effective stop", () => {
    const lowerStopBracket = calculateBracket({
      assetType: "equity", currency: "USD", last: 115.8, averageCost: 100,
      volatilityClass: "normal", atr14: 2, swingLow20: 94,
      bollingerUpper20: 110, sma30: 98, high52Week: 120,
    });
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], bracket: lowerStopBracket }],
    });
    const position = report.positions.find(row => row.portfolio.ticker === "AAA")!;
    expect(position.stopProtection.gainLockFloor).toBe(107.9);
    expect(position.stopProtection.effectiveStop).toBe(position.bracket.stopLoss);
    expect(position.stopProtection.floorToStopGapPerShare).toBeCloseTo(14.4);
    expect(position.stopProtection.floorToStopGapTotal).toBeCloseTo(28.8);
    expect(position.stopProtection.status).toBe("effective_stop_below_floor");
    expect(position.stopProtection.enforcement).toBe("advisory_only");
    expect(position.bracket.stopLoss).toBe(lowerStopBracket.stopLoss);
  });

  it("includes MMF in allocation but excludes it from stop risk", () => {
    const report = computeReport(base);
    const myr = report.currencies.find(c => c.currency === "MYR")!;
    expect(myr.positionsWithPrices).toBe(1);
    expect(myr.positionsWithoutPrices).toBe(1);
    expect(report.positions.find(p => p.portfolio.ticker === "MMF")?.management.status).toBe("cash_equivalent");
    expect(report.risk.find(c => c.currency === "MYR")?.eligiblePositions).toBe(1);
  });

  it("marks the user's Maybank fund as non-sellable in the report",()=>{const fund={...base.positions[1],ticker:"18003765.FD"};const report=computeReport({...base,positions:[fund]});expect(report.positions[0].sellable).toBe(false);expect(report.positions[0].management.status).toBe("cash_equivalent")});

  it("reports source freshness inputs and completeness without inventing dates", () => {
    const report = computeReport(base);
    expect(report.completeness).toEqual({
      positionCount: 3, pricedPositions: 2, unpricedPositions: 1,
      datedYahooPositions: 1, positionsWithoutBrackets: ["BBB"],
    });
    expect(report.positions.find(p => p.portfolio.ticker === "MMF")?.asOf).toBeNull();
  });


  it("applies automatic TP1 sizing to eligible MYR and USD equities without settings", () => {
    const myr = { ...base.positions[2], ticker: "0480", qty: 2900, currency: "MYR" as const, marketPrice: 0.5 };
    const usd = { ...base.positions[0], ticker: "AAPL", qty: 7, currency: "USD" as const };
    const report = computeReport({ ...base, positions: [myr, usd], exitPolicies: {} });
    const p0480 = report.positions.find(p => p.portfolio.ticker === "0480")!.exitPlan!;
    const paapl = report.positions.find(p => p.portfolio.ticker === "AAPL")!.exitPlan!;
    expect(p0480.policySource).toBe("default"); expect(p0480.tp1Quantity).toBe(800); expect(p0480.tp2QuantityAfterTp1).toBe(2100);
    expect(paapl.policySource).toBe("default"); expect(paapl.tp1Quantity).toBe(2); expect(paapl.tp2QuantityAfterTp1).toBe(5);
  });

  it("reports actual TP1 percentage after lot rounding", () => {
    const holding = { ...base.positions[0], ticker: "0480", qty: 2900, currency: "MYR" as const };
    const plan = computeReport({ ...base, positions: [holding], exitPolicies: {} }).positions[0].exitPlan!;
    expect(plan.tp1Fraction).toBe(0.3);
    expect(plan.tp1Quantity).toBe(800);
    expect(plan.tp1ActualFraction).toBeCloseTo(800 / 2900);
  });

  it("uses one TP1 share for a three-share USD equity while retaining two shares", () => {
    const nvda = { ...base.positions[0], ticker: "NVDA", qty: 3 };
    const plan = computeReport({ ...base, positions: [nvda], exitPolicies: {} }).positions[0].exitPlan!;
    expect(plan.tp1Quantity).toBe(1);
    expect(plan.tp1Remaining).toBe(2);
    expect(plan.tp2QuantityAfterTp1).toBe(2);
    expect(plan.slQuantity).toBe(3);
    expect(plan.notes.join(" ")).toContain("minimum partial quantity");
  });

  it("leaves ETFs unconfigured and permits custom overrides", () => {
    const spus = { ...base.positions[0], ticker: "SPUS", assetType: "etf" as const, qty: 15.0997 };
    const automatic = computeReport({ ...base, positions: [spus], exitPolicies: {} }).positions[0].exitPlan!;
    expect(automatic.configured).toBe(false);
    const custom = computeReport({ ...base, positions: [spus], exitPolicies: { SPUS: { tp1Fraction: .3, lotSize: .0001 } } }).positions[0].exitPlan!;
    expect(custom.configured).toBe(true); expect(custom.policySource).toBe("custom");
  });

  it("uses the effective ratcheted trailing stop for management and portfolio risk", () => {
    const report = computeReport({ ...base, positions: [{ ...base.positions[0], trailing: { highestClose: 125, highWatermarkDate: "2026-11-30", chandelierCandidate: 117.5, effectiveStop: 117.5, atrMultiplier: 2.5, resetReason: null } }] });
    expect(report.positions[0].bracket.stopLoss).toBe(117.5);
    expect(report.positions[0].trailing?.highestClose).toBe(125);
    expect(report.positions[0].management.stopDistanceAtr).toBeCloseTo((115.8 - 117.5) / indicators.atr14!);
    expect(report.risk[0].coveredPositions).toBe(1);
  });

  it("withholds an IPO-discovery trailing stop from the bracket and stop-risk coverage", () => {
    const ipoIndicators = calculateIndicators([{ high: 21.5, low: 19, close: 20.5 }]);
    const ipoBracket = calculateBracket({
      assetType: "equity", currency: "MYR", last: 20.5, averageCost: 22,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...ipoIndicators.adaptive, barsAvailable: 1 },
    });
    const report = computeReport({
      ...base,
      positions: [{
        ...base.positions[0], ticker: "IPO", currency: "MYR", qty: 4000,
        avgCost: 0.22, marketPrice: 0.205, bracket: ipoBracket, indicators: ipoIndicators,
        trailing: { highestClose: 0.205, highWatermarkDate: "2026-12-01", chandelierCandidate: null,
          effectiveStop: 0.163, atrMultiplier: 2.5, resetReason: null },
      }],
      cash: [{ currency: "MYR", amount: 1000 }],
    });
    expect(report.positions[0].bracket.status).toBe("insufficient_data");
    expect(report.positions[0].bracket.stopLoss).toBeNull();
    expect(report.positions[0].exitPlan?.slQuantity).toBe(4000);
    expect(report.positions[0].exitPlan?.slEstimatedProceeds).toBeNull();
    const myr = report.risk.find(row => row.currency === "MYR")!;
    expect(myr.coveredPositions).toBe(0);
    expect(myr.incompleteTickers).toContain("IPO");
    expect(myr.worstCaseLoss).toBeNull();
  });

  it("labels a six-bar IPO stop as a provisional technical bracket with confidence", () => {
    const ipoCandles = Array.from({ length: 6 }, (_, index) => ({
      high: 0.21 + index * 0.003, low: 0.18 + index * 0.002, close: 0.19 + index * 0.003,
    }));
    const ipoIndicators = calculateIndicators(ipoCandles);
    const ipoBracket = calculateBracket({
      assetType: "equity", currency: "MYR", last: 0.205, averageCost: 0.22,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...ipoIndicators.adaptive, barsAvailable: 6 },
    });
    const report = computeReport({
      ...base,
      positions: [{
        ...base.positions[0], ticker: "IPO6", currency: "MYR", qty: 4000,
        avgCost: 0.22, marketPrice: 0.205, bracket: ipoBracket, indicators: ipoIndicators,
        trailing: {
          highestClose: 0.205, highWatermarkDate: "2026-12-01", chandelierCandidate: null,
          effectiveStop: ipoBracket.stopLoss, technicalStop: ipoBracket.stopLoss, previousStop: null,
          atrMultiplier: 2.5, resetReason: null,
        },
      }],
      cash: [{ currency: "MYR", amount: 1000 }],
    });
    const trailing = report.positions[0].trailing!;
    expect(trailing.stopSource).toContain("Provisional technical bracket");
    expect(trailing.stopSource).toContain("6 bars");
    expect(trailing.stopSource).toContain("very_low confidence");
  });

  it("separates limited-history stop exposure from confirmed portfolio risk", () => {
    const provisional = { ...bracket, analysisMode: "limited_history" as const, stopLoss: 90 };
    const report = computeReport({
      ...base,
      positions: [
        base.positions[0],
        { ...base.positions[0], ticker: "IPO", qty: 10, bracket: provisional },
      ],
      cash: [],
    });
    const usd = report.risk.find(row => row.currency === "USD")!;
    expect(usd.confirmedTickers).toEqual(["AAA"]);
    expect(usd.provisionalTickers).toEqual(["IPO"]);
    expect(usd.confirmed.worstCaseLoss).not.toBeNull();
    expect(usd.provisional.worstCaseLoss).not.toBeNull();
    expect(usd.worstCaseLoss).toBeCloseTo(Math.max(0,
      (base.positions[0].avgCost - bracket.stopLoss!) * 2 +
      (base.positions[0].avgCost - provisional.stopLoss!) * 10,
    ));
  });

  it("flags concentration per currency and never merges USD with MYR", () => {
    const report = computeReport({
      ...base,
      positions: [base.positions[0], { ...base.positions[1], qty: 1000 }],
      cash: [],
    });
    expect(report.concentration.map(p => p.ticker)).toContain("MMF");
    expect(report.currencies).toHaveLength(2);
  });
});

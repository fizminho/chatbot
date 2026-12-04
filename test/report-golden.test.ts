import { describe, expect, it } from "vitest";
import { computeReport, type ComputeReportInput } from "../src/calc/report";
import { calculateBracket } from "../src/calc/brackets";
import { calculateIndicators } from "../src/calc/indicators";

// Fixed, synthetic market data. These fixtures deliberately avoid network data,
// wall-clock defaults and portfolio-specific secrets.
const candles = Array.from({ length: 80 }, (_, index) => ({
  high: 101 + index * 0.2,
  low: 99 + index * 0.2,
  close: 100 + index * 0.2,
}));
const indicators = calculateIndicators(candles);
const bracket = calculateBracket({
  assetType: "equity",
  currency: "USD",
  last: 115.8,
  averageCost: 100,
  volatilityClass: "normal",
  atr14: indicators.atr14,
  swingLow20: indicators.swing20.low,
  bollingerUpper20: indicators.bollinger20.upper,
  sma30: indicators.sma[30],
  high52Week: null,
});

const baseline: ComputeReportInput = {
  generatedAt: "2026-12-01T00:00:00.000Z",
  positions: [
    {
      ticker: "AAA", currency: "USD", qty: 2, avgCost: 100, marketPrice: 115.8,
      assetType: "equity", source: "yahoo", asOf: "2026-11-30",
      exchangeTimezone: "America/New_York", bracket, indicators,
    },
    {
      ticker: "MMF", currency: "MYR", qty: 100, avgCost: 1, marketPrice: 1.01,
      assetType: "mmf", source: "manual", asOf: null, exchangeTimezone: null,
      bracket: calculateBracket({
        assetType: "mmf", currency: "MYR", last: 1.01, averageCost: 1,
        volatilityClass: "low", atr14: null, swingLow20: null,
        bollingerUpper20: null, sma30: null, high52Week: null,
      }),
      indicators: null,
    },
    {
      ticker: "BBB", currency: "MYR", qty: 10, avgCost: 5, marketPrice: null,
      assetType: "equity", source: "unavailable", asOf: null,
      exchangeTimezone: "Asia/Kuala_Lumpur",
      bracket: calculateBracket({
        assetType: "equity", currency: "MYR", last: null, averageCost: 5,
        volatilityClass: "normal", atr14: null, swingLow20: null,
        bollingerUpper20: null, sma30: null, high52Week: null,
      }),
      indicators: null,
    },
  ],
  cash: [{ currency: "USD", amount: 20 }, { currency: "MYR", amount: 5 }],
  trades: [],
};

describe("computeReport regression goldens", () => {
  it("golden 1: mixed-currency baseline with an unpriced holding", () => {
    const report = computeReport(baseline);
    expect({
      generatedAt: report.generatedAt,
      tickers: report.positions.map(row => row.portfolio.ticker),
      aaaMarketValue: report.positions[0].portfolio.marketValue,
      usdTotal: report.currencies.find(row => row.currency === "USD")?.totalValue,
      myrTotal: report.currencies.find(row => row.currency === "MYR")?.totalValue,
      myrIncomplete: report.risk.find(row => row.currency === "MYR")?.incompleteTickers,
      combinedNav: report.combinedPortfolio.totalValueMyr,
    }).toEqual({
      generatedAt: "2026-12-01T00:00:00.000Z",
      tickers: ["AAA", "MMF", "BBB"],
      aaaMarketValue: 231.6,
      usdTotal: 251.6,
      myrTotal: null,
      myrIncomplete: ["BBB"],
      combinedNav: null,
    });
  });

  it("golden 2: advisory stop-protection review never mutates the bracket", () => {
    const lowerStopBracket = calculateBracket({
      assetType: "equity", currency: "USD", last: 115.8, averageCost: 100,
      volatilityClass: "normal", atr14: 2, swingLow20: 94,
      bollingerUpper20: 110, sma30: 98, high52Week: 120,
    });
    const position = computeReport({
      ...baseline,
      positions: [{ ...baseline.positions[0], bracket: lowerStopBracket }],
    }).positions[0];
    expect({
      stopLoss: position.bracket.stopLoss,
      gainLockFloor: position.stopProtection.gainLockFloor,
      reviewStatus: position.stopProtection.status,
      enforcement: position.stopProtection.enforcement,
    }).toEqual({
      stopLoss: lowerStopBracket.stopLoss,
      gainLockFloor: 107.9,
      reviewStatus: "effective_stop_below_floor",
      enforcement: "advisory_only",
    });
  });

  it("golden 3: MMF remains allocatable but excluded from stop risk", () => {
    const report = computeReport(baseline);
    const myr = report.currencies.find(row => row.currency === "MYR")!;
    expect({
      priced: myr.positionsWithPrices,
      unpriced: myr.positionsWithoutPrices,
      management: report.positions.find(row => row.portfolio.ticker === "MMF")?.management.status,
      eligibleForRisk: report.risk.find(row => row.currency === "MYR")?.eligiblePositions,
    }).toEqual({
      priced: 1,
      unpriced: 1,
      management: "cash_equivalent",
      eligibleForRisk: 1,
    });
  });

  it("golden 4: an unpriced holding stays visible and incomplete", () => {
    const report = computeReport(baseline);
    const position = report.positions.find(row => row.portfolio.ticker === "BBB")!;
    expect({
      marketPrice: position.portfolio.marketPrice,
      marketValue: position.portfolio.marketValue,
      freshness: position.freshness.status,
      stopLoss: position.bracket.stopLoss,
      incompleteTickers: report.risk.find(row => row.currency === "MYR")?.incompleteTickers,
    }).toEqual({
      marketPrice: null,
      marketValue: null,
      freshness: "unknown",
      stopLoss: null,
      incompleteTickers: ["BBB"],
    });
  });

  it("golden 5: a valid trailing stop is used by management and risk", () => {
    const report = computeReport({
      ...baseline,
      positions: [{
        ...baseline.positions[0],
        trailing: {
          highestClose: 125, highWatermarkDate: "2026-11-30",
          chandelierCandidate: 117.5, effectiveStop: 117.5,
          atrMultiplier: 2.5, resetReason: null,
        },
      }],
    });
    expect({
      stopLoss: report.positions[0].bracket.stopLoss,
      watermark: report.positions[0].trailing?.highestClose,
      coveredPositions: report.risk.find(row => row.currency === "USD")?.coveredPositions,
    }).toEqual({
      stopLoss: 117.5,
      watermark: 125,
      coveredPositions: 1,
    });
  });

  it("golden 6: combined MYR valuation is available only with complete FX and prices", () => {
    const complete = computeReport({
      ...baseline,
      positions: baseline.positions.slice(0, 2),
      usdMyrRate: 4.5,
    });
    const missingFx = computeReport({
      ...baseline,
      positions: baseline.positions.slice(0, 2),
      usdMyrRate: null,
    });
    expect({
      total: complete.combinedPortfolio.totalValueMyr,
      invested: complete.combinedPortfolio.investedValueMyr,
      cash: complete.combinedPortfolio.cashValueMyr,
      aaaWeight: Number(complete.combinedPortfolio.positions.find(row => row.ticker === "AAA")?.weightPct?.toFixed(2)),
      missingFxTotal: missingFx.combinedPortfolio.totalValueMyr,
      missingFxWeights: missingFx.combinedPortfolio.positions.map(row => row.weightPct),
    }).toEqual({
      total: 1238.2,
      invested: 1143.2,
      cash: 95,
      aaaWeight: 84.18,
      missingFxTotal: null,
      missingFxWeights: [null, null],
    });
  });

  it("golden 7: TP1 sizing follows the remaining position and measured ATR", () => {
    const strong = { ...baseline.positions[0], ticker: "AAPL", qty: 100 };
    const weak = {
      ...baseline.positions[0], ticker: "0480", qty: 2900,
      currency: "MYR" as const,
      indicators: {
        ...indicators,
        adaptive: {
          ...indicators.adaptive,
          confidence: "low" as const,
          maturityStage: "developing" as const,
        },
      },
      bracket: {
        ...bracket,
        confidence: "low" as const,
        maturityStage: "developing" as const,
        riskReward1: 0.8,
        riskReward2: 1.6,
      },
    };
    const report = computeReport({
      ...baseline,
      positions: [strong, weak],
    });
    const strongPlan = report.positions.find(row => row.portfolio.ticker === "AAPL")!.exitPlan!;
    const weakPlan = report.positions.find(row => row.portfolio.ticker === "0480")!.exitPlan!;
    expect({
      strongFraction: strongPlan.tp1Fraction,
      weakFraction: weakPlan.tp1Fraction,
      weakTp1Qty: weakPlan.tp1Quantity,
      weakTp2Qty: weakPlan.tp2QuantityAfterTp1,
      weakPolicySource: weakPlan.policySource,
    }).toEqual({
      strongFraction: 0.4,
      weakFraction: 0.6,
      weakTp1Qty: 1700,
      weakTp2Qty: 1200,
      weakPolicySource: "automatic",
    });
  });

  it("golden 8: early IPO history cannot be upgraded into confirmed stop coverage", () => {
    const ipoIndicators = calculateIndicators([{ high: 21.5, low: 19, close: 20.5 }]);
    const ipoBracket = calculateBracket({
      assetType: "equity", currency: "MYR", last: 20.5, averageCost: 22,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...ipoIndicators.adaptive, barsAvailable: 1 },
    });
    const report = computeReport({
      ...baseline,
      positions: [{
        ...baseline.positions[0], ticker: "IPO", currency: "MYR", qty: 4000,
        avgCost: 22, marketPrice: 20.5, bracket: ipoBracket, indicators: ipoIndicators,
        trailing: {
          highestClose: 20.5, highWatermarkDate: "2026-12-01",
          chandelierCandidate: null, effectiveStop: 16.3,
          atrMultiplier: 2.5, resetReason: null,
        },
      }],
      cash: [{ currency: "MYR", amount: 1000 }],
    });
    const position = report.positions[0];
    const myrRisk = report.risk.find(row => row.currency === "MYR")!;
    expect({
      bracketStatus: position.bracket.status,
      stopLoss: position.bracket.stopLoss,
      covered: myrRisk.coveredPositions,
      incomplete: myrRisk.incompleteTickers,
      worstCaseLoss: myrRisk.worstCaseLoss,
    }).toEqual({
      bracketStatus: "insufficient_data",
      stopLoss: null,
      covered: 0,
      incomplete: ["IPO"],
      worstCaseLoss: null,
    });
  });
});

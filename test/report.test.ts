import { describe, expect, it } from "vitest";
import { computeReport, v2BracketAsLegacy, type ComputeReportInput } from "../src/calc/report";
import { calculateIndicatorsV2 } from "../src/calc/indicators-v2";
import { classifyRegime, regimeInputFromIndicators } from "../src/calc/regime";
import { calculateV2Features } from "../src/calc/features";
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

function legacyReportJson(report: ReturnType<typeof computeReport>): string {
  const legacy = structuredClone(report);
  for (const position of legacy.positions) {
    const row = position as unknown as Record<string, unknown>;
    delete row.indicatorsV2;
    delete row.regime;
    delete row.benchmarkSymbol;
    delete row.benchmarkAsOf;
    delete row.featuresV2;
    delete row.decisionV2;
    delete row.bracketV2;
    delete row.trailingV2;
    delete row.levelsAuthority;
  }
  const root = legacy as unknown as Record<string, unknown>;
  delete root.portfolioRiskV2;
  delete root.portfolioRiskV2ActionQueue;
  delete root.accountingV2;
  return JSON.stringify(legacy);
}

describe("effective stop breach reporting", () => {
  const structural = {
    status: "ready" as const, stopLoss: 138.5, stopBasis: "structure" as const, lossCapBinding: false,
    volatilityClass: "normal" as const, atrMultiplier: 2.5, tickSize: 0.01, tickSource: "test",
    tickNote: null, takeProfit1: 161.03, takeProfit2: 172.55, riskReward1: 2, riskReward2: 3,
    targetMethod: "structure" as const, target2Method: "measured_move" as const,
    resistanceCandidates: [161.03, 172.55], recentHigherLow: null,
    breakevenWinRateGross: 1/3, breakevenWinRateNet: null, feeEstimateComplete: false,
    feeNote: null, note: "Structural bracket",
  };
  const trailing = {
    highestHigh: 160, highWatermarkHighDate: "2026-11-20", watermarkMode: "high" as const,
    watermarkValue: 160, candidateChandelier: 139.01, effectiveStop: 139.01,
    previousStop: 138, atrMultiplier: 2.5, lotProtectiveStop: null,
    timeStopAdvisory: false, intradayStopBreachPossible: false, resetReason: null,
  };

  it("marks a close below the effective ratcheted stop as stop_breached, not ready", () => {
    const result = v2BracketAsLegacy(bracket, structural, 127.53, trailing, 132.234);
    expect(result.stopLoss).toBe(139.01);
    expect(result.status).toBe("stop_breached");
    expect(result.riskReward1).toBeNull();
    expect(result.note).toContain("latest daily close is at or below the effective stop");
  });

  it("retains ready status when the latest close remains above the effective stop", () => {
    const result = v2BracketAsLegacy(bracket, structural, 145, trailing, 132.234);
    expect(result.status).toBe("ready");
    expect(result.riskReward1).toBeGreaterThan(0);
  });

  it("prioritises a breached effective stop when V2 has no clean target", () => {
    const noTarget = { ...structural, status: "no_clean_target" as const, takeProfit1: null, takeProfit2: null,
      riskReward1: null, riskReward2: null, targetMethod: null, target2Method: null };
    const result = v2BracketAsLegacy(bracket, noTarget, 127.53, trailing, 132.234);
    expect(result.status).toBe("stop_breached");
  });
});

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
    const sizing = report.positions[0].sizing!;
    expect(sizing.status).toBe("blocked");
    expect(sizing.currency).toBe("USD");
    expect(sizing.riskBudget).toBeNull();
    expect(sizing.reason).toContain("combined MYR NAV");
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

  it("marks the user's Maybank fund as non-sellable in the report",()=>{const fund={...base.positions[1],ticker:"18003765.FD",instrumentConfig:{ticker:"18003765.FD",assetType:"mmf" as const,sellable:false,lotSize:null,fractional:false,minOrderValue:null,strategy:"income" as const,sector:null,benchmark:null,nextEventDate:null,notes:null}};const report=computeReport({...base,positions:[fund]});expect(report.positions[0].sellable).toBe(false);expect(report.positions[0].management.status).toBe("cash_equivalent")});

  it("exposes v2 indicators and the confirmed regime as additive reference fields", () => {
    const candles = Array.from({ length: 80 }, (_, index) => ({
      high: 101 + index * 0.2, low: 99 + index * 0.2, close: 100 + index * 0.2,
    }));
    const indicatorsV2 = calculateIndicatorsV2(candles);
    const previousV2 = calculateIndicatorsV2(candles.slice(0, -1));
    const regime = classifyRegime(regimeInputFromIndicators(indicatorsV2), regimeInputFromIndicators(previousV2));
    const featuresV2 = calculateV2Features({ indicators: indicatorsV2, regime: regime.regime, stopLoss: base.positions[0].bracket.stopLoss, riskReward1: base.positions[0].bracket.riskReward1 });
    const baselineReport = computeReport({ ...base, positions: [base.positions[0]] });
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], indicatorsV2, regime, featuresV2, benchmarkSymbol: "SPY", benchmarkAsOf: "2026-12-01" }],
    });
    expect(report.positions[0].indicatorsV2?.adx14).toBe(indicatorsV2.adx14);
    expect(report.positions[0].regime).toEqual(regime);
    expect(report.positions[0].benchmarkSymbol).toBe("SPY");
    expect(report.positions[0].benchmarkAsOf).toBe("2026-12-01");
    expect(report.positions[0].featuresV2?.researchComposite).toBe(featuresV2.researchComposite);
    // The complete legacy report contract must serialize identically whether
    // additive v2 analysis fields are present or absent.
    expect(legacyReportJson(report)).toBe(legacyReportJson(baselineReport));
    expect(report.positions[0].management).toEqual(baselineReport.positions[0].management);
    expect(report.positions[0].bracket).toEqual(baselineReport.positions[0].bracket);
    expect(report.positions[0].exitPlan).toEqual(baselineReport.positions[0].exitPlan);
  });

  it("reports source freshness inputs and completeness without inventing dates", () => {
    const report = computeReport(base);
    expect(report.completeness).toEqual({
      positionCount: 3, pricedPositions: 2, unpricedPositions: 1,
      datedYahooPositions: 1, positionsWithoutBrackets: ["BBB"],
    });
    expect(report.positions.find(p => p.portfolio.ticker === "MMF")?.asOf).toBeNull();
  });


  it("withholds automatic TP1 sizing when ATR evidence is missing", () => {
    const holding = { ...base.positions[0], ticker: "UNKNOWN_VOL", indicators: null, volatilityClass: undefined };
    const plan = computeReport({ ...base, positions: [holding] }).positions[0].exitPlan!;
    expect(plan.configured).toBe(false);
    expect(plan.tp1Quantity).toBeNull();
    expect(plan.decision.status).toBe("unavailable");
  });

  it("calculates TP1 allocation from each holding's technical evidence", () => {
    const strong = { ...base.positions[0], ticker: "AAPL", qty: 100, volatilityClass: "normal" as const };
    const weak = { ...base.positions[0], ticker: "0480", qty: 2900, currency: "MYR" as const, volatilityClass: "high" as const,
      indicators: { ...indicators, adaptive: { ...indicators.adaptive, confidence: "low" as const, maturityStage: "developing" as const } },
      bracket: { ...bracket, confidence: "low" as const, maturityStage: "developing" as const, riskReward1: 0.8, riskReward2: 1.6 } };
    const report = computeReport({ ...base, positions: [strong, weak] });
    const strongPlan = report.positions.find(p => p.portfolio.ticker === "AAPL")!.exitPlan!;
    const weakPlan = report.positions.find(p => p.portfolio.ticker === "0480")!.exitPlan!;
    expect(strongPlan.tp1Fraction).toBe(0.4);
    expect(weakPlan.tp1Fraction).toBe(0.6);
    expect(weakPlan.tp1Quantity).toBe(1700);
    expect(weakPlan.tp2QuantityAfterTp1).toBe(1200);
    expect(weakPlan.policySource).toBe("automatic");
  });

  it("uses measured ATR volatility rather than the manually stored volatility class for TP1 sizing", () => {
    const lowSetting = { ...base.positions[0], ticker: "LOW_SETTING", qty: 100, volatilityClass: "low" as const };
    const highSetting = { ...base.positions[0], ticker: "HIGH_SETTING", qty: 100, volatilityClass: "high" as const };
    const report = computeReport({ ...base, positions: [lowSetting, highSetting] });
    const lowPlan = report.positions.find(position => position.portfolio.ticker === "LOW_SETTING")!.exitPlan!;
    const highPlan = report.positions.find(position => position.portfolio.ticker === "HIGH_SETTING")!.exitPlan!;
    expect(lowPlan.tp1Fraction).toBe(highPlan.tp1Fraction);
  });

  it("uses the current remaining holding when TP1 completion is inferred from the trade ledger", () => {
    const holding = { ...base.positions[0], ticker: "AAPL", qty: 70, tp1AlreadyFilled: true };
    const report = computeReport({ ...base, positions: [holding] });
    const plan = report.positions[0].exitPlan!;
    expect(plan.tp1AlreadyFilled).toBe(true);
  });

  it("enables SPUS fractional exit sizing for the verified Moomoo sell increment", () => {
    const spus = { ...base.positions[0], ticker: "SPUS", assetType: "etf" as const, qty: 15.0997, instrumentConfig: { ticker: "SPUS", assetType: "etf" as const, sellable: true, lotSize: 0.0001, fractional: true, minOrderValue: 0.01, strategy: "unknown" as const, sector: null, benchmark: null, nextEventDate: null, notes: null } };
    const position = computeReport({ ...base, positions: [spus], usdMyrRate: 4.5 }).positions[0];
    expect(position.instrumentConfig).toMatchObject({ ticker: "SPUS", fractional: true, lotSize: 0.0001, minOrderValue: 0.01 });
    expect(position.exitPlan?.configured).toBe(true);
    expect(position.exitPlan?.lotSize).toBe(0.0001);
    expect(position.exitPlan?.tp1Quantity).toBeGreaterThan(0);
    expect(position.exitPlan?.tp2QuantityAfterTp1).toBeGreaterThan(0);
    expect(position.exitPlan?.slQuantity).toBe(15.0997);
    expect(position.exitPlan?.decision.status).not.toBe("unavailable");
    expect(position.sizing?.maximumQuantityByRisk).not.toBeNull();
    expect(Number.isInteger(position.sizing?.recommendedAdditionalQuantity)).toBe(true);
  });

  it("uses the effective ratcheted trailing stop for management and portfolio risk", () => {
    const report = computeReport({ ...base, positions: [{ ...base.positions[0], trailing: { highestClose: 125, highWatermarkDate: "2026-11-30", chandelierCandidate: 117.5, effectiveStop: 117.5, atrMultiplier: 2.5, resetReason: null } }] });
    expect(report.positions[0].bracket.stopLoss).toBe(117.5);
    expect(report.positions[0].trailing?.highestClose).toBe(125);
    expect(report.positions[0].management.stopDistanceAtr).toBeCloseTo((115.8 - 117.5) / indicators.atr14!);
    expect(report.risk[0].coveredPositions).toBe(1);
  });

  it("reassesses weak bracket status after a valid trailing stop tightens risk", () => {
    const weakBracket = { ...bracket, status: "weak_reward_risk" as const, riskReward1: 0.8,
      note: "TP1 is less than 1R above the latest close because nearby resistance limits the reward." };
    const tightenedStop = 115.8 - (weakBracket.takeProfit1! - 115.8) / 1.4;
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], bracket: weakBracket, trailing: {
        highestClose: 125, highWatermarkDate: "2026-11-30", chandelierCandidate: tightenedStop,
        effectiveStop: tightenedStop, atrMultiplier: 2.5, resetReason: null,
      } }],
    });
    const position = report.positions[0];
    expect(position.bracket.stopLoss).toBeCloseTo(tightenedStop);
    expect(position.bracket.riskReward1).toBeCloseTo(1.4);
    expect(position.bracket.status).toBe("ready");
    expect(position.evidence.dimensions.find(item => item.key === "exit_structure")?.points).toBe(20);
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

  it("keeps native concentration separate while exposing a combined MYR portfolio basis", () => {
    const report = computeReport({
      ...base,
      positions: [base.positions[0], { ...base.positions[1], qty: 1000 }],
      cash: [],
    });
    expect(report.concentration.map(p => p.ticker)).toContain("MMF");
    expect(report.currencies).toHaveLength(2);
  });

  it("calculates combined MYR NAV and cross-currency position weights when FX and prices are complete", () => {
    const report = computeReport({
      ...base,
      positions: [base.positions[0], base.positions[1]],
      usdMyrRate: 4.5,
    });
    expect(report.combinedPortfolio.valuationComplete).toBe(true);
    expect(report.combinedPortfolio.totalValueMyr).toBeCloseTo(1238.2);
    expect(report.combinedPortfolio.investedValueMyr).toBeCloseTo(1143.2);
    expect(report.combinedPortfolio.cashValueMyr).toBeCloseTo(95);
    expect(report.combinedPortfolio.positions.find(p => p.ticker === "AAA")?.weightPct).toBeCloseTo(84.18, 1);
    expect(report.combinedPerformance?.costBasisMyr).toBeCloseTo(1000);
    expect(report.combinedPerformance?.unrealizedPnlMyr).toBeCloseTo(143.2);
    expect(report.combinedPerformance?.unrealizedReturnPct).toBeCloseTo(14.32);
    expect(report.combinedPerformance?.realizedPnlComplete).toBe(false);
    expect(report.combinedConcentration.map(p => p.ticker)).toContain("AAA");
    expect(report.combinedRisk?.worstCaseLoss).not.toBeNull();
    expect(report.positions.find(p => p.portfolio.ticker === "AAA")?.sizing?.riskCurrency).toBe("MYR");
  });


  it("exposes bracket and trailing v2 as reference context without changing v1 decisions", () => {
    const shadowBracket = {
      status: "ready" as const, stopLoss: 108, stopBasis: "structure" as const, lossCapBinding: false,
      volatilityClass: "normal" as const, atrMultiplier: 2.5, tickSize: 0.01, tickSource: "test",
      tickNote: null, takeProfit1: 120, takeProfit2: 130, riskReward1: 2, riskReward2: 3,
      targetMethod: "structure" as const, target2Method: "structure" as const, resistanceCandidates: [120, 130], recentHigherLow: null,
      breakevenWinRateGross: 1/3, breakevenWinRateNet: null, feeEstimateComplete: false,
      feeNote: "withheld", note: "reference only",
    };
    const shadowTrailing = {
      highestHigh: 125, highWatermarkHighDate: "2026-11-30", watermarkMode: "high" as const, watermarkValue: 125, candidateChandelier: 117.5,
      effectiveStop: 117.5, previousStop: 110, atrMultiplier: 2, lotProtectiveStop: null,
      timeStopAdvisory: false, intradayStopBreachPossible: false, resetReason: null,
    };
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], bracketV2: shadowBracket, trailingV2: shadowTrailing }],
    });
    const position = report.positions[0];
    expect(position.bracketV2).toEqual(shadowBracket);
    expect(position.trailingV2).toEqual(shadowTrailing);
    expect(position.bracket).toEqual(base.positions[0].bracket);
    expect(position.management.actionLabel).toBe(computeReport(base).positions[0].management.actionLabel);
  });

  it("withholds combined MYR NAV and weights if FX or any holding valuation is missing", () => {
    const withoutFx = computeReport({ ...base, usdMyrRate: null });
    expect(withoutFx.combinedPortfolio.totalValueMyr).toBeNull();
    expect(withoutFx.combinedPerformance).toBeNull();
    expect(withoutFx.combinedPortfolio.positions.every(p => p.weightPct === null)).toBe(true);
    const withMissingPrice = computeReport({ ...base, usdMyrRate: 4.5 });
    expect(withMissingPrice.combinedPortfolio.totalValueMyr).toBeNull();
  });

  it("uses V2 structural targets and the V2 ratcheted stop for mature positions when explicitly authoritative", () => {
    const v2Bracket = {
      status: "ready" as const, stopLoss: 108, stopBasis: "structure" as const, lossCapBinding: false,
      volatilityClass: "normal" as const, atrMultiplier: 2.5, tickSize: 0.01, tickSource: "test",
      tickNote: null, takeProfit1: 120, takeProfit2: 130, riskReward1: 2, riskReward2: 3,
      targetMethod: "structure" as const, target2Method: "measured_move" as const,
      resistanceCandidates: [120, 130], recentHigherLow: 106,
      breakevenWinRateGross: 1/3, breakevenWinRateNet: null, feeEstimateComplete: false,
      feeNote: "withheld", note: "V2 structural reference",
    };
    const v2Trailing = {
      highestHigh: 125, highWatermarkHighDate: "2026-11-30", watermarkMode: "high" as const,
      watermarkValue: 125, candidateChandelier: 112.5, effectiveStop: 112.5, previousStop: 110,
      atrMultiplier: 2.5, lotProtectiveStop: null, timeStopAdvisory: false,
      intradayStopBreachPossible: false, resetReason: null,
    };
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], bracketV2: v2Bracket, trailingV2: v2Trailing, levelsAuthority: "v2" }],
    });
    const position = report.positions[0];
    expect(position.levelsAuthority).toBe("v2");
    expect(position.bracket.stopLoss).toBe(112.5);
    expect(position.bracket.takeProfit1).toBe(120);
    expect(position.bracket.takeProfit2).toBe(130);
    expect(position.bracket.riskReward1).toBeCloseTo((120 - 115.8) / (115.8 - 112.5));
    expect(position.trailing?.effectiveStop).toBe(112.5);
    expect(position.exitPlan?.slEstimatedProceeds).toBeCloseTo(225);
    expect(report.risk.find(row => row.currency === "USD")?.coveredPositions).toBe(1);
  });

  it("keeps a V2 protective stop authoritative when structural targets are unavailable", () => {
    const noTarget = {
      status: "no_clean_target" as const, stopLoss: 110, stopBasis: "structure" as const, lossCapBinding: false,
      volatilityClass: "normal" as const, atrMultiplier: 2.5, tickSize: 0.01, tickSource: "test",
      tickNote: null, takeProfit1: null, takeProfit2: null, riskReward1: null, riskReward2: null,
      targetMethod: null, target2Method: null, resistanceCandidates: [116], recentHigherLow: 106,
      breakevenWinRateGross: null, breakevenWinRateNet: null, feeEstimateComplete: false,
      feeNote: "withheld", note: "No clean target",
    };
    const report = computeReport({
      ...base,
      positions: [{ ...base.positions[0], marketPrice: 109, bracketV2: noTarget, levelsAuthority: "v2" }],
    });
    expect(report.positions[0].bracket.stopLoss).toBe(110);
    expect(report.positions[0].bracket.takeProfit1).toBeNull();
    expect(report.positions[0].management.status).toBe("stop_breached");
    expect(report.positions[0].exitPlan?.decision.status).toBe("sell_all_stop");
    expect(report.positions[0].exitPlan?.slEstimatedProceeds).toBeCloseTo(220);
  });

});

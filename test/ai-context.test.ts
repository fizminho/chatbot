import { describe, expect, it } from "vitest";
import { buildAiContext, routeAiQuestion } from "../src/ai/context";
import { PORTFOLIO_SYSTEM_INSTRUCTION, PROMPT_VERSION } from "../src/ai/prompt";
import type { ComputedReport } from "../src/calc/report";

function reportFixture(): ComputedReport {
  const position = (ticker: string, action: string, transition: string) => ({
    name: ticker,
    portfolio: { ticker, currency: "USD", quantity: 2, averageCost: 100, marketPrice: 110, marketValue: 220, weightPct: 10 },
    decisionV2: {
      action, transition, previousAction: transition === "unchanged" ? action : "HOLD", asOfDate: "2026-12-05",
      gatesTriggered: [], addBlockers: ["negative_news_tone"], advisories: ["stalled_position"], reviewTriggers: [{ condition: "Review the stop level", level: 100 }],
    },
    bracket: { levelSource: "structural", stopLoss: 95, takeProfit1: 120 },
    bracketV2: { stopLoss: 90, takeProfit1: 118, stopBasis: "higher_low", lossCapBinding: false, targetMethod: "structure", target2Method: "volatility_projection", recentHigherLow: 96, breakevenWinRateGross: 0.4, breakevenWinRateNet: 0.45, feeEstimateComplete: true, tickSize: 0.01 },
    trailing: { effectiveStop: 94 },
    trailingV2: { effectiveStop: 95, timeStopAdvisory: true, candidateChandelier: 93 },
    indicators: { signal: { label: "Negative" }, rsi14: 55 },
    freshness: { status: "fresh" },
    researchArtifact: ticker === "NVDA" ? { schemaVersion: "research_v1", thesis: { strategy: "trend" }, nextAction: { action: "REDUCE_RISK" }, isProbability: false } : null,
  });
  const positions = [
    position("NVDA", "REDUCE_RISK", "escalated"),
    position("AAPL", "HOLD", "unchanged"),
    position("MSFT", "WATCH", "unchanged"),
  ];
  const combinedPositions = positions.map((item,index) => ({
    ticker: item.portfolio.ticker, currency: "USD" as const, marketValue: 220,
    marketValueMyr: 990, weightPct: [30,20,10][index],
  }));
  return {
    generatedAt: "2026-12-05T10:00:00.000Z",
    freshness: { status: "fresh", staleTickers: [], undatedTickers: [] },
    positions,
    actionQueue: [{ ticker: "NVDA" }, { ticker: "AAPL" }] as never,
    currencies: [],
    combinedPortfolio: {
      currency: "MYR", usdMyrRate: 4.5, fxAvailable: true, valuationComplete: true,
      investedValueMyr: 2970, cashValueMyr: 2030, totalValueMyr: 5000, cashWeightPct: 40,
      positions: combinedPositions,
    },
    combinedPerformance: null,
    combinedConcentration: combinedPositions.map(p=>({ticker:p.ticker,currency:"USD" as const,weightPct:p.weightPct??0})),
    combinedRisk: null, risk: [], concentration: [],
    portfolioRiskV2: {
      policyVersion: "portfolio_risk_v2.0", asOfDate: "2026-12-05", status: "ready",
      methodology: "historical_daily_returns_myr", isForecast: false, observations: 60,
      incompleteTickers: [], portfolioVolatilityDailyPct: 1, portfolioVolatilityAnnualizedPct: 15,
      historicalVaR95OneDayPct: 2, historicalES95OneDayPct: 3, historicalVaR95TenDayPct: 6,
      historicalES95TenDayPct: 8, maxDrawdownPct: 10, currentDrawdownPct: 2,
      effectiveBetsValueWeighted: 3, effectiveBetsRiskWeighted: 2,
      usdExposurePctNav: 60, usdFxUp5PctNavImpact: 3, usdFxDown5PctNavImpact: -3,
      marketDown10PctStressNavImpact: -8, marketDown10PctStressByCurrency: [],
      correlations: [], clusters: [],
      positions: [
        { ticker: "NVDA", shareOfPortfolioRiskPct: 60 },
        { ticker: "AAPL", shareOfPortfolioRiskPct: 30 },
        { ticker: "MSFT", shareOfPortfolioRiskPct: 10 },
      ],
      portfolioBetaByCurrency: [], notes: [],
    },
    portfolioRiskV2ActionQueue: [],
    accountingV2: null,
    completeness: { positionCount: 3, pricedPositions: 3, unpricedPositions: 0, datedYahooPositions: 3, positionsWithoutBrackets: [] },
  } as unknown as ComputedReport;
}

describe("deterministic AI question routing and context slimming", () => {
  const report = reportFixture();

  it("routes a ticker question and sends only that position plus the complete MYR summary", () => {
    const context = buildAiContext("Review NVDA risk", report);
    expect(context.route).toEqual({ intent: "position_review", ticker: "NVDA" });
    expect(context.scope).toBe("position");
    expect((context.report.positions as unknown[])).toHaveLength(1);
    expect((context.report.combinedPortfolio as { positions: unknown[]; totalValueMyr: number }).positions).toHaveLength(1);
    expect((context.report.combinedPortfolio as { totalValueMyr: number }).totalValueMyr).toBe(5000);
  });

  it("removes competing level copies while retaining non-price structural metadata", () => {
    const context = buildAiContext("Review NVDA risk", report);
    const position = (context.report.positions as Array<Record<string, unknown>>)[0];
    expect(position).not.toHaveProperty("bracketV2");
    expect(position).not.toHaveProperty("trailing");
    expect(position.researchArtifact).toMatchObject({ schemaVersion: "research_v1", nextAction: { action: "REDUCE_RISK" } });
    expect(position.bracket).toMatchObject({ levelSource: "structural", stopLoss: 95 });
    expect(position.levelDetails).toMatchObject({ stopBasis: "higher_low", targetMethod: "structure" });
    expect(position.trailingV2).not.toHaveProperty("timeStopAdvisory");
    expect(position.indicators).not.toHaveProperty("signal");
  });

  it("includes add blockers in what-changed context and uses the Decision V2 prompt contract", () => {
    const context = buildAiContext("What changed since yesterday?", report);
    expect(context.whatChanged[0].reasons).toContain("negative_news_tone");
    expect(PROMPT_VERSION).toBe("portfolio_prompt_v2.6");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("Decision Engine V2");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("single set of effective levels");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("researchArtifact");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).not.toContain("V1 calculations remain the source for stops");
  });

  it("routes portfolio risk and ranks only the top risk contributors", () => {
    const context = buildAiContext("Review portfolio correlation and risk", report);
    expect(context.route.intent).toBe("portfolio_risk");
    expect((context.report.positions as Array<{portfolio:{ticker:string}}>).map(p=>p.portfolio.ticker)).toEqual(["NVDA","AAPL","MSFT"]);
  });

  it("builds a deterministic what-changed digest from decision transitions", () => {
    const context = buildAiContext("What changed since yesterday?", report);
    expect(context.route.intent).toBe("what_changed");
    expect(context.whatChanged).toMatchObject([{ ticker: "NVDA", previousAction: "HOLD", action: "REDUCE_RISK", transition: "escalated" }]);
  });

  it("does not mistake a short ticker for part of a longer symbol", () => {
    const withShort = { ...report, positions: [
      ...(report.positions as unknown[]),
      { portfolio: { ticker: "A" } },
    ] } as unknown as ComputedReport;
    expect(routeAiQuestion("Review AAPL", withShort).ticker).toBe("AAPL");
  });

  it("does not invent a Daily Losers list when that discovery data is absent", () => {
    const context = buildAiContext("Show today's top losers", report);
    expect(context.route.intent).toBe("opportunity");
    expect(context.limitations.join(" ")).toContain("Daily Losers discovery results are not included");
  });
});

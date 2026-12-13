import { describe, expect, it } from "vitest";
import { calculatePositionSizing } from "../src/calc/position-sizing";

const totals = [{ currency: "USD" as const, totalValue: 100000, availableCash: 5000 }];
const base = {
  ticker: "AAPL", currency: "USD" as const, assetType: "equity" as const,
  quantity: 20, currentPrice: 100, stopLoss: 90, marketDataFresh: true,
  analysisMode: "standard" as const, confidence: "standard" as const,
};

describe("automatic position risk sizing", () => {
  it("limits additional quantity by risk budget, concentration and available cash", () => {
    const [result] = calculatePositionSizing([base], totals);
    expect(result.status).toBe("ready");
    expect(result.riskBudget).toBe(1000);
    expect(result.maximumQuantityByRisk).toBe(100);
    expect(result.maximumQuantityByAllocation).toBe(250);
    expect(result.maximumAllowedQuantity).toBe(100);
    expect(result.maximumAdditionalQuantity).toBe(80);
    expect(result.recommendedAdditionalQuantity).toBe(50);
    expect(result.cashRequired).toBe(5000);
  });

  it("does not assume an unverified fractional ETF buy increment", () => {
    const spus = { ...base, ticker: "SPUS", assetType: "etf" as const, quantity: 15.0997 };
    const [result] = calculatePositionSizing([spus], totals);
    expect(result.status).toBe("ready");
    expect(result.maximumQuantityByRisk).toBe(100);
    expect(result.maximumAdditionalQuantity).toBe(84);
    expect(result.recommendedAdditionalQuantity).toBe(50);
    expect(Number.isInteger(result.recommendedAdditionalQuantity!)).toBe(true);
  });

  it("reduces remaining risk budget by the other holdings' current stop exposure", () => {
    const other = { ...base, ticker: "MSFT", quantity: 500, currentPrice: 100, stopLoss: 90 };
    const [result] = calculatePositionSizing([base, other], totals);
    expect(result.riskBudget).toBe(1000);
    expect(result.recommendedAdditionalQuantity).toBe(0);
    expect(result.reason).toContain("aggregate portfolio stop-risk cap");
  });

  it("shares remaining portfolio risk across all open positions instead of reusing the same budget", () => {
    const positions = Array.from({ length: 10 }, (_, index) => ({
      ...base, ticker: "STOCK" + index, quantity: 20,
    }));
    const results = calculatePositionSizing(positions, totals);
    expect(results.every(row => row.recommendedAdditionalQuantity === 30)).toBe(true);
    const currentExposure = results.reduce((sum, row) => sum + (row.currentStopExposure ?? 0), 0);
    const addedExposure = results.reduce((sum, row) =>
      sum + (row.recommendedAdditionalQuantity ?? 0) * (row.perShareRisk ?? 0), 0);
    expect(currentExposure + addedExposure).toBeCloseTo(5000);
  });

  it("haircuts the per-position risk budget for limited history and low confidence", () => {
    const provisional = { ...base, ticker: "SKACAP", currency: "MYR" as const,
      currentPrice: 0.385, stopLoss: 0.32, quantity: 1000,
      analysisMode: "limited_history" as const, confidence: "low" as const };
    const [result] = calculatePositionSizing([provisional], [
      { currency: "MYR", totalValue: 100000, availableCash: 10000 },
    ]);
    expect(result.status).toBe("ready");
    expect(result.provisional).toBe(true);
    expect(result.confidenceFactor).toBe(0.5);
    expect(result.riskBudget).toBe(500);
    expect(result.maximumQuantityByRisk).toBe(7600);
    expect(result.maximumAdditionalQuantity).toBe(6600);
    expect(result.recommendedAdditionalQuantity).toBe(6600);
  });

  it("blocks additional buying when the latest price is at or below the stop", () => {
    const breached = { ...base, currentPrice: 85, stopLoss: 90 };
    const [result] = calculatePositionSizing([breached], totals);
    expect(result.status).toBe("blocked");
    expect(result.reason).toContain("Stop-loss breached");
    expect(result.recommendedAdditionalQuantity).toBeNull();
    expect(result.maximumAdditionalQuantity).toBeNull();
  });

  it("blocks all new sizing in a currency when another holding has stale or missing stop data", () => {
    const incomplete = { ...base, ticker: "UNKNOWN", stopLoss: null };
    const result = calculatePositionSizing([base, incomplete], totals);
    expect(result).toHaveLength(2);
    expect(result.every(row => row.status === "blocked")).toBe(true);
    expect(result[0].recommendedAdditionalQuantity).toBeNull();
  });

  it("blocks IPO-discovery holdings and never mixes USD and MYR budgets", () => {
    const result = calculatePositionSizing([
      base,
      { ...base, ticker: "IPO", analysisMode: "ipo_early_stage" as const },
      { ...base, ticker: "BURSA", currency: "MYR" as const, currentPrice: 1, stopLoss: 0.9 },
    ], [
      { currency: "USD", totalValue: 100000, availableCash: 5000 },
      { currency: "MYR", totalValue: 10000, availableCash: 1000 },
    ]);
    expect(result.find(row => row.ticker === "IPO")?.status).toBe("blocked");
    expect(result.find(row => row.ticker === "BURSA")?.riskBudget).toBe(100);
  });

  it("reports an existing position above its risk-based maximum without proposing an add", () => {
    const oversized = { ...base, quantity: 150 };
    const [result] = calculatePositionSizing([oversized], totals);
    expect(result.status).toBe("over_budget");
    expect(result.excessQuantity).toBe(50);
    expect(result.recommendedAdditionalQuantity).toBe(0);
  });

  it("uses one MYR NAV and converts USD risk and allocation limits", () => {
    const myr = { ...base, ticker: "BURSA", currency: "MYR" as const,
      quantity: 100, currentPrice: 10, stopLoss: 9 };
    const result = calculatePositionSizing([base, myr], [
      { currency: "USD", totalValue: 100000, availableCash: 5000 },
      { currency: "MYR", totalValue: 100000, availableCash: 1000 },
    ], { combinedPortfolio: { totalValueMyr: 100000, cashValueMyr: 6000, usdMyrRate: 4.5, valuationComplete: true } });
    const usd = result.find(row => row.ticker === "AAPL")!;
    expect(usd.riskCurrency).toBe("MYR");
    expect(usd.riskBudget).toBe(1000);
    expect(usd.maximumQuantityByRisk).toBe(22);
    expect(usd.maximumQuantityByAllocation).toBe(55);
  });

  it("uses net MYR cash across wallets when one native wallet is negative", () => {
    const result = calculatePositionSizing([base], [
      { currency: "USD", totalValue: 600.3, availableCash: -399.7 },
      { currency: "MYR", totalValue: 3647.66, availableCash: 3647.66 },
    ], {
      combinedPortfolio: {
        totalValueMyr: 100000,
        cashValueMyr: 1849.01,
        usdMyrRate: 4.5,
        valuationComplete: true,
      },
    });
    expect(result[0].status).toBe("ready");
    expect(result[0].recommendedAdditionalQuantity).toBe(2);
    expect(result[0].cashRequired).toBe(200);
  });

  it("withholds combined sizing when the MYR NAV or required FX is incomplete", () => {
    const result = calculatePositionSizing([base], totals, {
      combinedPortfolio: { totalValueMyr: null, cashValueMyr: null, usdMyrRate: null, valuationComplete: false },
    });
    expect(result[0].status).toBe("blocked");
    expect(result[0].riskBudget).toBeNull();
    expect(result[0].reason).toContain("combined MYR NAV");
  });

  it("rejects non-finite or negative holding quantities", () => {
    expect(() => calculatePositionSizing([{ ...base, quantity: Number.POSITIVE_INFINITY }], totals)).toThrow("quantity is invalid");
    expect(() => calculatePositionSizing([{ ...base, quantity: -1 }], totals)).toThrow("quantity is invalid");
  });

  it("rejects invalid risk policy percentages", () => {
    expect(() => calculatePositionSizing([base], totals, { perPositionRiskPct: 6 })).toThrow("percentages are invalid");
  });
});

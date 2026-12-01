import { describe, expect, it } from "vitest";
import { comparePositionScenarios } from "../src/calc/position-scenarios";

describe("read-only position decision scenarios", () => {
  it("compares hold, add, reduce and wait without changing the existing stop", () => {
    const result = comparePositionScenarios({
      currentQuantity: 3, averageCost: 156.42, currentPrice: 152.55,
      stopLoss: 122.04, proposedAddQuantity: 1, purchaseFee: 0,
      cashAvailable: 100, cashAfterProposedAdd: -52.55,
      currencyPortfolioValue: 1288.28,
    });
    expect(result.scenarios.map(row => row.action)).toEqual(["HOLD", "REDUCE_25", "WAIT"]);
    expect(result.scenarios[0].quantity).toBe(3);
    expect(result.scenarios[1].quantity).toBe(2.25);
    expect(result.scenarios[1].cashAfter).toBeCloseTo(214.4125);
    expect(result.scenarios[1].priceToStopExposure).toBeLessThan(result.scenarios[0].priceToStopExposure!);
    expect(result.scenarios[2].quantity).toBe(3);
  });

  it("includes a buy-more comparison only when the hypothetical purchase fits cash", () => {
    const result = comparePositionScenarios({
      currentQuantity: 3, averageCost: 100, currentPrice: 90, stopLoss: 80,
      proposedAddQuantity: 1, purchaseFee: 1, cashAvailable: 200,
      cashAfterProposedAdd: 109, currencyPortfolioValue: 1000,
    });
    expect(result.scenarios.map(row => row.action)).toEqual(["HOLD", "BUY_MORE", "REDUCE_25", "WAIT"]);
    const add = result.scenarios[1];
    expect(add.quantity).toBe(4);
    expect(add.averageCost).toBeCloseTo(97.75);
    expect(add.cashAfter).toBe(109);
    expect(add.priceToStopExposure).toBe(40);
  });

  it("withholds buy-more comparison when cash or portfolio values are incomplete", () => {
    const result = comparePositionScenarios({
      currentQuantity: 1, averageCost: 10, currentPrice: 9, stopLoss: null,
      proposedAddQuantity: 2, purchaseFee: 0, cashAvailable: 10,
      cashAfterProposedAdd: -8, currencyPortfolioValue: null,
    });
    expect(result.addScenarioAvailable).toBe(false);
    expect(result.scenarios).toHaveLength(3);
    expect(result.scenarios[0].positionWeightPct).toBeNull();
    expect(result.scenarios[0].priceToStopExposure).toBeNull();
  });

  it("rounds a known-lot trim down and suppresses a trim below one full lot", () => {
    const lotAware = comparePositionScenarios({
      currentQuantity: 2900, averageCost: 0.39, currentPrice: 0.405, stopLoss: 0.324,
      proposedAddQuantity: null, purchaseFee: 0, cashAvailable: 100, cashAfterProposedAdd: null,
      currencyPortfolioValue: 4640.85, quantityIncrement: 100,
      currentGrossLossAtStop: 191.4, currentGainAtStop: 0, currentNetPnlAtStop: -191.4,
    });
    const reduce = lotAware.scenarios.find(row => row.action === "REDUCE_25")!;
    expect(reduce.quantity).toBe(2200);
    expect(reduce.grossLossAtStop).toBeCloseTo(145.2);
    const threeShares = comparePositionScenarios({
      currentQuantity: 3, averageCost: 156.42, currentPrice: 152.55, stopLoss: 122.04,
      proposedAddQuantity: null, purchaseFee: 0, cashAvailable: 0, cashAfterProposedAdd: null,
      currencyPortfolioValue: 1000, quantityIncrement: 1,
    });
    expect(threeShares.scenarios.map(row => row.action)).toEqual(["HOLD", "WAIT"]);
  });
});

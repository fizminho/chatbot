import { describe, expect, it } from "vitest";
import { amountInMyr, calculateCombinedPortfolio } from "../../src/calc/combined-portfolio";

describe("combined MYR portfolio", () => {
  it("converts USD holdings and cash while preserving native values", () => {
    const result = calculateCombinedPortfolio(
      [
        { ticker: "US1", currency: "USD", marketValue: 100 },
        { ticker: "MY1", currency: "MYR", marketValue: 500 },
      ],
      [{ currency: "USD", amount: 20 }, { currency: "MYR", amount: 30 }],
      4.5,
    );
    expect(result.totalValueMyr).toBe(1070);
    expect(result.investedValueMyr).toBe(950);
    expect(result.cashValueMyr).toBe(120);
    expect(result.positions[0].marketValue).toBe(100);
    expect(result.positions[0].marketValueMyr).toBe(450);
    expect(result.positions[0].weightPct).toBeCloseTo(42.0561, 3);
    expect(result.valuationComplete).toBe(true);
  });

  it("subtracts negative USD cash from combined MYR NAV", () => {
    const result = calculateCombinedPortfolio(
      [
        { ticker: "US1", currency: "USD", marketValue: 1000 },
        { ticker: "MY1", currency: "MYR", marketValue: 500 },
      ],
      [{ currency: "USD", amount: -399.7 }, { currency: "MYR", amount: 30 }],
      4.5,
    );
    expect(result.investedValueMyr).toBe(5000);
    expect(result.cashValueMyr).toBeCloseTo(-1768.65);
    expect(result.totalValueMyr).toBeCloseTo(3231.35);
    expect(result.valuationComplete).toBe(true);
  });

  it("withholds all combined weights when a holding price is missing", () => {
    const result = calculateCombinedPortfolio(
      [{ ticker: "US1", currency: "USD", marketValue: 100 }, { ticker: "MY1", currency: "MYR", marketValue: null }],
      [{ currency: "USD", amount: 20 }, { currency: "MYR", amount: 30 }],
      4.5,
    );
    expect(result.totalValueMyr).toBeNull();
    expect(result.positions.every(position => position.weightPct === null)).toBe(true);
    expect(result.valuationComplete).toBe(false);
  });

  it("withholds USD conversion when FX is unavailable", () => {
    expect(amountInMyr(100, "USD", null)).toBeNull();
    const result = calculateCombinedPortfolio(
      [{ ticker: "MY1", currency: "MYR", marketValue: 500 }],
      [{ currency: "USD", amount: 20 }],
      null,
    );
    expect(result.totalValueMyr).toBeNull();
    expect(result.fxAvailable).toBe(false);
  });

  it("handles a MYR-only portfolio without requiring FX", () => {
    const result = calculateCombinedPortfolio(
      [{ ticker: "MY1", currency: "MYR", marketValue: 500 }],
      [{ currency: "MYR", amount: 30 }],
      null,
    );
    expect(result.totalValueMyr).toBe(530);
    expect(result.positions[0].weightPct).toBeCloseTo(94.3396, 3);
  });
});

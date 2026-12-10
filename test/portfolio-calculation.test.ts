import { describe, expect, it } from "vitest";
import { calculatePortfolio } from "../src/calc/portfolio";

describe("native-currency portfolio calculations", () => {
  it("calculates market value, unrealized P/L and currency-specific weight", () => {
    const result = calculatePortfolio(
      [{ ticker: "AAPL", currency: "USD", qty: 7, avgCost: 200.1, marketPrice: 220 }],
      [{ currency: "USD", amount: 460 }],
    );
    expect(result.positions[0].costBasis).toBeCloseTo(1400.7);
    expect(result.positions[0].marketValue).toBe(1540);
    expect(result.positions[0].unrealizedPnl).toBeCloseTo(139.3);
    expect(result.positions[0].weightPct).toBeCloseTo(77.0, 1);
    expect(result.currencies[0].totalValue).toBe(2000);
  });

  it("includes cash in the 100% native-currency allocation weights", () => {
    const result = calculatePortfolio(
      [{ ticker: "AAPL", currency: "USD", qty: 7, avgCost: 200.1, marketPrice: 220 }],
      [{ currency: "USD", amount: 460 }],
    );
    const summary = result.currencies[0];
    expect(result.positions[0].weightPct).toBeCloseTo(77);
    expect(summary.cashWeightPct).toBeCloseTo(23);
    expect(result.positions[0].weightPct! + summary.cashWeightPct!).toBeCloseTo(100);
  });

  it("replays complete weighted-average trades and includes buy and sell fees", () => {
    const result = calculatePortfolio(
      [{ ticker: "AAPL", currency: "USD", qty: 7, avgCost: 200.1, marketPrice: 220 }],
      [],
      [
        { id: 1, ticker: "AAPL", side: "buy", qty: 10, price: 200, fee: 1 },
        { id: 2, ticker: "AAPL", side: "sell", qty: 3, price: 220, fee: 1 },
      ],
    );
    expect(result.positions[0].realizedHistoryComplete).toBe(true);
    expect(result.positions[0].realizedPnl).toBeCloseTo(58.7);
  });

  it("shows realized P/L from matched sales when the open holding does not reconcile", () => {
    const result = calculatePortfolio(
      [{ ticker: "nvda", currency: "USD", qty: 8, avgCost: 105, marketPrice: 130 }],
      [],
      [
        { id: 1, ticker: "NVDA", side: "buy", qty: 10, price: 100, fee: 10 },
        { id: 2, ticker: "NVDA", side: "sell", qty: 4, price: 120, fee: 4 },
      ],
    );
    expect(result.positions[0].realizedHistoryComplete).toBe(false);
    expect(result.positions[0].realizedPnl).toBeCloseTo(72);
  });

  it("does not invent realized P/L for imported or incomplete transaction history", () => {
    const result = calculatePortfolio(
      [{ ticker: "NVDA", currency: "USD", qty: 2, avgCost: 120, marketPrice: 130 }],
      [],
      [{ id: 2, ticker: "NVDA", side: "sell", qty: 1, price: 140, fee: 0 }],
    );
    expect(result.positions[0].realizedHistoryComplete).toBe(false);
    expect(result.positions[0].realizedPnl).toBeNull();
  });

  it("keeps USD and MYR totals separate", () => {
    const result = calculatePortfolio(
      [
        { ticker: "AAPL", currency: "USD", qty: 1, avgCost: 100, marketPrice: 110 },
        { ticker: "1155", currency: "MYR", qty: 100, avgCost: 5, marketPrice: 5.5 },
      ],
      [{ currency: "USD", amount: 10 }, { currency: "MYR", amount: 20 }],
    );
    expect(result.currencies.find(x => x.currency === "USD")?.totalValue).toBe(120);
    expect(result.currencies.find(x => x.currency === "MYR")?.totalValue).toBe(570);
  });

  it("marks a currency total incomplete when any position has no market price", () => {
    const result = calculatePortfolio(
      [{ ticker: "MMF", currency: "MYR", qty: 100, avgCost: 1, marketPrice: null }],
      [{ currency: "MYR", amount: 50 }],
    );
    expect(result.currencies[0].totalValue).toBeNull();
    expect(result.currencies[0].positionsWithoutPrices).toBe(1);
  });

  it("accepts finite negative cash balances and includes them in native-currency NAV", () => {
    const result = calculatePortfolio(
      [{ ticker: "NVDA", currency: "USD", qty: 10, avgCost: 80, marketPrice: 100 }],
      [{ currency: "USD", amount: -399.7 }],
    );
    expect(result.currencies.find(x => x.currency === "USD")?.cash).toBe(-399.7);
    expect(result.currencies.find(x => x.currency === "USD")?.totalValue).toBe(600.3);
    expect(result.currencies.find(x => x.currency === "USD")?.cashWeightPct).toBeCloseTo(-66.5834, 3);
  });

  it("rejects invalid numeric input", () => {
    expect(() => calculatePortfolio(
      [{ ticker: "BAD", currency: "USD", qty: -1, avgCost: 2, marketPrice: 3 }], [],
    )).toThrow("Invalid numeric value");
    expect(() => calculatePortfolio([], [{ currency: "USD", amount: Number.NaN }]))
      .toThrow("Cash must be a finite amount.");
    expect(() => calculatePortfolio([], [{ currency: "USD", amount: Number.POSITIVE_INFINITY }]))
      .toThrow("Cash must be a finite amount.");
  });
});

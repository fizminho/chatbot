import { describe, expect, it } from "vitest";
import { calculatePortfolioRisk } from "../src/calc/portfolio-risk";

describe("native-currency portfolio stop risk", () => {
  it("sums losses at stops and expresses loss as a share of currency portfolio value", () => {
    const result = calculatePortfolioRisk([
      { ticker: "AAPL", currency: "USD", assetType: "equity", quantity: 10, averageCost: 200, stopLoss: 180 },
      { ticker: "MSFT", currency: "USD", assetType: "equity", quantity: 5, averageCost: 100, stopLoss: 90 },
    ], [{ currency: "USD", totalValue: 3000 }]);
    expect(result.currencies[0].netPnlAtStops).toBe(-250);
    expect(result.currencies[0].worstCaseLoss).toBe(250);
    expect(result.currencies[0].worstCaseLossPct).toBeCloseTo(8.3333333);
  });

  it("nets a stop above cost against losses without treating gains as losses", () => {
    const result = calculatePortfolioRisk([
      { ticker: "AAPL", currency: "USD", assetType: "equity", quantity: 10, averageCost: 100, stopLoss: 120 },
      { ticker: "MSFT", currency: "USD", assetType: "equity", quantity: 10, averageCost: 100, stopLoss: 80 },
    ], [{ currency: "USD", totalValue: 2000 }]);
    expect(result.currencies[0].netPnlAtStops).toBe(0);
    expect(result.currencies[0].worstCaseLoss).toBe(0);
  });

  it("breaks stop risk into gross losses, gain offsets and per-position contributions", () => {
    const result = calculatePortfolioRisk([
      { ticker: "LOSS", currency: "USD", assetType: "equity", quantity: 10, averageCost: 100, stopLoss: 90 },
      { ticker: "GAIN", currency: "USD", assetType: "equity", quantity: 5, averageCost: 100, stopLoss: 110 },
    ], [{ currency: "USD", totalValue: 2000 }]);
    const usd = result.currencies[0];
    expect(usd.grossLoss).toBe(100);
    expect(usd.gainOffset).toBe(50);
    expect(usd.worstCaseLoss).toBe(50);
    expect(usd.positions.find(p => p.ticker === "LOSS")?.grossLossContributionPct).toBe(100);
    expect(usd.positions.find(p => p.ticker === "GAIN")?.gainAtStop).toBe(50);
  });

  it("withholds risk when any equity or ETF has no valid stop", () => {
    const result = calculatePortfolioRisk([
      { ticker: "AAPL", currency: "USD", assetType: "equity", quantity: 10, averageCost: 100, stopLoss: 90 },
      { ticker: "BAD", currency: "USD", assetType: "etf", quantity: 2, averageCost: 10, stopLoss: null },
    ], [{ currency: "USD", totalValue: 1200 }]);
    expect(result.currencies[0].worstCaseLoss).toBeNull();
    expect(result.currencies[0].incompleteTickers).toEqual(["BAD"]);
  });

  it("excludes MMFs and never combines USD with MYR", () => {
    const result = calculatePortfolioRisk([
      { ticker: "AAPL", currency: "USD", assetType: "equity", quantity: 1, averageCost: 100, stopLoss: 90 },
      { ticker: "MMF", currency: "MYR", assetType: "mmf", quantity: 100, averageCost: 1, stopLoss: null },
    ], [
      { currency: "USD", totalValue: 200 },
      { currency: "MYR", totalValue: 100 },
    ]);
    expect(result.currencies).toHaveLength(2);
    expect(result.currencies[0].worstCaseLoss).toBe(10);
    expect(result.currencies[1].eligiblePositions).toBe(0);
    expect(result.currencies[1].worstCaseLoss).toBe(0);
  });

  it("separates confirmed risk from provisional IPO risk while retaining the combined scenario", () => {
    const result = calculatePortfolioRisk([
      { ticker: "MATURE", currency: "MYR", assetType: "equity", quantity: 100, averageCost: 1, stopLoss: 0.9 },
      { ticker: "IPO", currency: "MYR", assetType: "equity", quantity: 100, averageCost: 1, stopLoss: 0.8, provisional: true },
    ], [{ currency: "MYR", totalValue: 500 }]);
    const myr = result.currencies[0];
    expect(myr.confirmed.worstCaseLoss).toBeCloseTo(10);
    expect(myr.provisional.worstCaseLoss).toBeCloseTo(20);
    expect(myr.worstCaseLoss).toBeCloseTo(30);
    expect(myr.confirmedTickers).toEqual(["MATURE"]);
    expect(myr.provisionalTickers).toEqual(["IPO"]);
  });

  it("separates current-price-to-stop exposure from cost-basis P/L at stop", () => {
    const result = calculatePortfolioRisk([
      { ticker: "NVDA", currency: "USD", assetType: "equity", quantity: 3,
        averageCost: 156.42, currentPrice: 152.55, stopLoss: 122.04 },
    ], [{ currency: "USD", totalValue: 1288.28 }]);
    const position = result.currencies[0].positions[0];
    expect(position.grossLoss).toBeCloseTo(103.14);
    expect(position.pnlAtStop).toBeCloseTo(-103.14);
    expect(position.priceToStopExposure).toBeCloseTo(91.53);
  });

  it("ignores empty zero-quantity position definitions", () => {
    const result = calculatePortfolioRisk([
      { ticker: "EMPTY", currency: "USD", assetType: "equity", quantity: 0, averageCost: 0, stopLoss: null },
    ], [{ currency: "USD", totalValue: 500 }]);
    expect(result.currencies[0].eligiblePositions).toBe(0);
    expect(result.currencies[0].worstCaseLoss).toBe(0);
  });

  it("reports loss amount but withholds percentage if portfolio valuation is incomplete", () => {
    const result = calculatePortfolioRisk([
      { ticker: "AAPL", currency: "USD", assetType: "equity", quantity: 1, averageCost: 100, stopLoss: 90 },
    ], [{ currency: "USD", totalValue: null }]);
    expect(result.currencies[0].worstCaseLoss).toBe(10);
    expect(result.currencies[0].worstCaseLossPct).toBeNull();
  });
});

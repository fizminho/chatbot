import { describe, expect, it } from "vitest";
import { buildReportPositionScenarioContext } from "../src/calc/position-scenarios";
import type { ComputedReport } from "../src/calc/report";

const report = {
  positions: [
    { portfolio: { ticker: "NVDA", currency: "USD", quantity: 3, averageCost: 156.42, marketPrice: 152.55 }, assetType: "equity", sellable: true, bracket: { stopLoss: 122.04 } },
    { portfolio: { ticker: "0483", currency: "MYR", quantity: 4000, averageCost: 0.22, marketPrice: 0.205 }, assetType: "equity", sellable: true, bracket: { stopLoss: 0.163 } },
    { portfolio: { ticker: "18003765.FD", currency: "MYR", quantity: 1000, averageCost: 1, marketPrice: 1 }, assetType: "mmf", sellable: false, bracket: { stopLoss: null } },
    { portfolio: { ticker: "NO_PRICE", currency: "USD", quantity: 2, averageCost: 10, marketPrice: null }, assetType: "equity", sellable: true, bracket: { stopLoss: null } },
  ],
  currencies: [
    { currency: "USD", cash: 0, totalValue: 1288.28 },
    { currency: "MYR", cash: 1627.85, totalValue: 4640.85 },
  ],
} as unknown as ComputedReport;

describe("report-level read-only position scenarios", () => {
  it("provides hold, illustrative reduce and wait scenarios without inventing a buy size", () => {
    const result = buildReportPositionScenarioContext(report);
    const nvda = result.find(row => row.ticker === "NVDA")!;
    expect(nvda.scenarios.map(row => row.action)).toEqual(["HOLD", "REDUCE_25", "WAIT"]);
    expect(nvda.addMoreAssessment).toBe("not_assessed_without_purchase_size");
    expect(nvda.scenarios[0].quantity).toBe(3);
    expect(nvda.scenarios[1].quantity).toBe(2.25);
    expect(nvda.scenarios[1].cashAfter).toBeGreaterThan(nvda.scenarios[0].cashAfter);
    expect(nvda.scenarios[0].stopRiskFromCurrentPrice).toBeCloseTo((152.55 - 122.04) * 3);
  });

  it("keeps native currency sleeves separate and labels provisional levels through the report context", () => {
    const result = buildReportPositionScenarioContext(report);
    const bursa = result.find(row => row.ticker === "0483")!;
    expect(bursa.currency).toBe("MYR");
    expect(bursa.scenarios[0].cashAfter).toBe(1627.85);
    expect(bursa.scenarios[0].positionWeightPct).toBeCloseTo((4000 * 0.205 / 4640.85) * 100);
  });

  it("never creates equity-style trim advice for non-sellable MMF and withholds values without a price", () => {
    const result = buildReportPositionScenarioContext(report);
    const mmf = result.find(row => row.ticker === "18003765.FD")!;
    const noPrice = result.find(row => row.ticker === "NO_PRICE")!;
    expect(mmf.scenarios).toEqual([]);
    expect(mmf.limitation).toContain("not eligible");
    expect(noPrice.scenarios).toEqual([]);
    expect(noPrice.limitation).toContain("market price");
  });
});

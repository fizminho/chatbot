import { describe, expect, it } from "vitest";
import { buildReportPositionScenarioContext } from "../src/calc/position-scenarios";
import type { ComputedReport } from "../src/calc/report";

const report = {
  positions: [
    { portfolio: { ticker: "NVDA", currency: "USD", quantity: 3, averageCost: 156.42, marketPrice: 152.55 }, assetType: "equity", sellable: true, bracket: { stopLoss: 122.04 }, exitPlan: { configured: true, lotSize: 1 } },
    { portfolio: { ticker: "0483", currency: "MYR", quantity: 4000, averageCost: 0.22, marketPrice: 0.205 }, assetType: "equity", sellable: true, bracket: { stopLoss: 0.163 }, exitPlan: { configured: true, lotSize: 100 } },
    { portfolio: { ticker: "SPUS", currency: "USD", quantity: 15.0997, averageCost: 55.308, marketPrice: 55.01 }, assetType: "etf", sellable: true, bracket: { stopLoss: 51.79 }, exitPlan: { configured: false, lotSize: null } },
    { portfolio: { ticker: "18003765.FD", currency: "MYR", quantity: 1000, averageCost: 1, marketPrice: 1 }, assetType: "mmf", sellable: false, bracket: { stopLoss: null } },
    { portfolio: { ticker: "NO_PRICE", currency: "USD", quantity: 2, averageCost: 10, marketPrice: null }, assetType: "equity", sellable: true, bracket: { stopLoss: null } },
  ],
  risk: [
    { currency: "USD", positions: [
      { ticker: "NVDA", provisional: false, grossLoss: 103.14, gainAtStop: 0, pnlAtStop: -103.14 },
      { ticker: "SPUS", provisional: false, grossLoss: 53.10, gainAtStop: 0, pnlAtStop: -53.10 },
    ] },
    { currency: "MYR", positions: [
      { ticker: "0483", provisional: true, grossLoss: 228, gainAtStop: 0, pnlAtStop: -228 },
    ] },
  ],
  currencies: [
    { currency: "USD", cash: 0, totalValue: 1288.28 },
    { currency: "MYR", cash: 1627.85, totalValue: 4640.85 },
  ],
} as unknown as ComputedReport;

describe("report-level read-only position scenarios", () => {
  it("uses report cost-basis stop risk and withholds an unexecutable 25% trim for a 3-share position", () => {
    const result = buildReportPositionScenarioContext(report);
    const nvda = result.find(row => row.ticker === "NVDA")!;
    expect(nvda.scenarios.map(row => row.action)).toEqual(["HOLD", "WAIT"]);
    expect(nvda.addMoreAssessment).toBe("not_assessed_without_purchase_size");
    expect(nvda.scenarios[0].quantity).toBe(3);
    expect(nvda.scenarios[0].grossLossAtStop).toBeCloseTo(103.14);
    expect(nvda.scenarios[0].priceToStopExposure).toBeCloseTo((152.55 - 122.04) * 3);
    expect(nvda.scenarios[1].quantity).toBe(3);
    expect(nvda.scenarios[1].grossLossAtStop).toBeCloseTo(103.14);
  });

  it("keeps native-currency sleeve weights and rounds Bursa trim to 100-unit lots", () => {
    const result = buildReportPositionScenarioContext(report);
    const bursa = result.find(row => row.ticker === "0483")!;
    expect(bursa.currency).toBe("MYR");
    expect(bursa.weightBasis).toBe("native_currency_sleeve_including_cash");
    expect(bursa.scenarios[0].cashAfter).toBe(1627.85);
    expect(bursa.scenarios[0].positionWeightPct).toBeCloseTo((4000 * 0.205 / 4640.85) * 100);
    expect(bursa.scenarios[0].grossLossAtStop).toBe(228);
    const reduce = bursa.scenarios.find(row => row.action === "REDUCE_25")!;
    expect(reduce.quantity).toBe(3000);
    expect(reduce.grossLossAtStop).toBe(171);
    expect(reduce.grossTrimProceeds).toBeCloseTo(205);
  });

  it("uses combined MYR NAV for cross-currency position weights when available", () => {
    const combinedReport = {
      ...report,
      combinedPortfolio: { totalValueMyr: 10000, usdMyrRate: 4.5 },
    } as unknown as ComputedReport;
    const result = buildReportPositionScenarioContext(combinedReport, 4.5);
    const nvda = result.find(row => row.ticker === "NVDA")!;
    expect(nvda.weightBasis).toBe("combined_myr_including_cash");
    expect(nvda.scenarios[0].positionWeightPct).toBeCloseTo((3 * 152.55 * 4.5 / 10000) * 100);
    expect(nvda.scenarios[0].nativeCurrencyPositionWeightPct).toBeCloseTo((3 * 152.55 / 1288.28) * 100);
  });

  it("withholds combined scenario weights when combined NAV or FX is unavailable", () => {
    const incompleteReport = {
      ...report,
      combinedPortfolio: { totalValueMyr: null, usdMyrRate: null },
    } as unknown as ComputedReport;
    const nvda = buildReportPositionScenarioContext(incompleteReport).find(row => row.ticker === "NVDA")!;
    expect(nvda.weightBasis).toBe("combined_myr_including_cash");
    expect(nvda.scenarios[0].positionWeightPct).toBeNull();
  });

  it("withholds ETF trims when the broker increment is unknown and excludes non-sellable MMF", () => {
    const result = buildReportPositionScenarioContext(report);
    const spus = result.find(row => row.ticker === "SPUS")!;
    const mmf = result.find(row => row.ticker === "18003765.FD")!;
    expect(spus.scenarios.map(row => row.action)).toEqual(["HOLD", "WAIT"]);
    expect(spus.limitation).toContain("quantity increment is unknown");
    expect(mmf.scenarios).toEqual([]);
    expect(mmf.limitation).toContain("not eligible");
  });

  it("withholds scenario values when market price is missing", () => {
    const noPrice = buildReportPositionScenarioContext(report).find(row => row.ticker === "NO_PRICE")!;
    expect(noPrice.scenarios).toEqual([]);
    expect(noPrice.limitation).toContain("market price");
  });
});

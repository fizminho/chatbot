import { describe, expect, it } from "vitest";
import { enrichPortfolioValueHistory } from "../../src/calc/portfolio-history";

describe("portfolio value history", () => {
  it("subtracts net external flows from value change", () => {
    const result = enrichPortfolioValueHistory([
      { snapshotDate: "2026-12-01", totalValue: 1000, netExternalFlow: 0, completeness: "complete" },
      { snapshotDate: "2026-12-02", totalValue: 1250, netExternalFlow: 200, completeness: "complete" },
      { snapshotDate: "2026-12-03", totalValue: 1200, netExternalFlow: -50, completeness: "complete" },
    ]);
    expect(result.map(row => row.changeExcludingExternalFlows)).toEqual([0, 50, 50]);
  });

  it("keeps incomplete valuation days as gaps while retaining their external flows", () => {
    const result = enrichPortfolioValueHistory([
      { snapshotDate: "2026-12-01", totalValue: 1000, netExternalFlow: 0, completeness: "complete" },
      { snapshotDate: "2026-12-02", totalValue: null, netExternalFlow: 100, completeness: "incomplete" },
      { snapshotDate: "2026-12-03", totalValue: 1150, netExternalFlow: 0, completeness: "complete" },
    ]);
    expect(result[1].changeExcludingExternalFlows).toBeNull();
    expect(result[2].changeExcludingExternalFlows).toBe(50);
  });

  it("uses manual-data observations after a complete baseline but keeps their quality label", () => {
    const result = enrichPortfolioValueHistory([
      { snapshotDate: "2026-12-01", totalValue: 1000, netExternalFlow: 0, completeness: "complete" },
      { snapshotDate: "2026-12-02", totalValue: 1050, netExternalFlow: 0, completeness: "manual_data" },
      { snapshotDate: "2026-12-03", totalValue: 1100, netExternalFlow: 0, completeness: "complete" },
    ]);
    expect(result[1].changeExcludingExternalFlows).toBe(50);
    expect(result[1].completeness).toBe("manual_data");
    expect(result[2].changeExcludingExternalFlows).toBe(100);
  });

  it("does not establish a baseline from manual-only valuations", () => {
    const result = enrichPortfolioValueHistory([
      { snapshotDate: "2026-12-01", totalValue: 1000, netExternalFlow: 0, completeness: "manual_data" },
      { snapshotDate: "2026-12-02", totalValue: 1050, netExternalFlow: 0, completeness: "manual_data" },
    ]);
    expect(result.every(row => row.changeExcludingExternalFlows === null)).toBe(true);
  });
});

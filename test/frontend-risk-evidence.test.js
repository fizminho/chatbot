import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
describe("risk and data-quality workspace", () => {
  const workspace = read("../frontend/src/risk/RiskEvidenceWorkspace.tsx");
  const app = read("../frontend/src/App.tsx");
  it("surfaces source, freshness, completeness and bracket coverage per holding", () => {
    for (const term of ["report.completeness.pricedPositions","report.freshness.staleTickers","report.freshness.undatedTickers","report.completeness.positionsWithoutBrackets","position.evidence.score"]) expect(workspace).toContain(term);
  });
  it("shows historical portfolio risk only when the Worker says it is ready", () => {
    expect(workspace).toContain('risk?.status==="ready"');
    expect(workspace).toContain("risk.historicalVaR95OneDayPct");
    expect(workspace).toContain("risk.maxDrawdownPct");
    expect(workspace).toContain("risk.notes.join");
  });
  it("does not infer missing correlations as zero or combine native currency stop scenarios", () => {
    expect(workspace).toContain("num(row.correlation,3)");
    expect(workspace).toContain("Correlation unavailable");
    expect(workspace).toContain("Currency sleeves are not added together.");
    expect(workspace).toContain("money(row.grossLoss,row.currency)");
  });
  it("adds a dedicated route and links risk items to Position Detail", () => {
    expect(app).toContain('id: "risk", label: "Risk & Data Quality"');
    expect(workspace).toContain("onOpenPosition(position.portfolio.ticker)");
  });
});

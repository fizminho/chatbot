import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Diagnostics, historical research and portfolio data workspaces", () => {
  it("uses the existing diagnostics, readiness and trigger APIs", () => {
    const api = read("../frontend/src/api/diagnostics.ts");
    const ui = read("../frontend/src/diagnostics/DiagnosticsWorkspace.tsx");
    expect(api).toContain("/api/diagnostics");
    expect(api).toContain("/api/decision-outcomes/readiness");
    expect(api).toContain("/api/decision-triggers/ack");
    expect(ui).toContain("Mark unseen triggers as seen");
    expect(ui).toContain("measurement-only");
    expect(ui).toContain("window.confirm");
  });
  it("uses the historical universe research endpoint and preserves its disclosure", () => {
    const api = read("../frontend/src/api/historical-research.ts");
    const ui = read("../frontend/src/research/HistoricalResearchWorkspace.tsx");
    expect(api).toContain("/api/research/historical-universe");
    expect(ui).toContain("up to eight");
    expect(ui).toContain("minimumSampleCount");
    expect(ui).toContain("Research limitations");
  });
  it("previews CSV import before creating zero-quantity drafts", () => {
    const api = read("../frontend/src/api/portfolio-data.ts");
    const ui = read("../frontend/src/data/PortfolioDataWorkspace.tsx");
    expect(api).toContain("/api/import/preview");
    expect(api).toContain("/api/import/confirm");
    expect(ui).toContain("Download CSV template");
    expect(ui).toContain("Confirm import");
    expect(ui).toContain("zero-quantity");
  });
  it("requires validated backup preview and exact restore confirmation", () => {
    const api = read("../frontend/src/api/portfolio-data.ts");
    const ui = read("../frontend/src/data/PortfolioDataWorkspace.tsx");
    expect(api).toContain("/api/export");
    expect(api).toContain("/api/restore/preview");
    expect(api).toContain("/api/restore/confirm");
    expect(ui).toContain("restorePreviewData.confirmation");
    expect(ui).toContain("window.confirm");
    expect(ui).toContain("atomic database batch");
  });
  it("adds the new screens to the React preview without changing production assets", () => {
    const app = read("../frontend/src/App.tsx");
    expect(app).toContain("DiagnosticsWorkspace");
    expect(app).toContain("HistoricalResearchWorkspace");
    expect(app).toContain("PortfolioDataWorkspace");
    expect(app).toContain("React migration preview");
  });
});

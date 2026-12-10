import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("React holding maintenance", () => {
  const manager = read("../frontend/src/dashboard/HoldingManager.tsx");
  const holdings = read("../frontend/src/api/holdings.ts");
  const workspace = read("../frontend/src/dashboard/HoldingsWorkspace.tsx");
  const docs = read("../docs/WORKSTREAM_B_HOLDINGS_TRADING.md");

  it("uses only the existing position write endpoints", () => {
    expect(holdings).toContain('"/api/positions"');
    expect(holdings).toContain('"/api/positions/" + encodeURIComponent(ticker)');
    expect(holdings).toContain('"/api/positions/" + encodeURIComponent(ticker) + "/nav"');
    expect(holdings).toContain('"Idempotency-Key": crypto.randomUUID()');
    expect(holdings).toContain('credentials: "same-origin"');
  });

  it("keeps the Worker's destructive confirmation string and metadata-only editing", () => {
    expect(holdings).toContain('confirmation: "DELETE HOLDING"');
    expect(manager).toContain("Quantity and average cost are never edited here");
    expect(manager).toContain('value="unchanged"');
    for (const label of ["Low", "Normal", "High"]) expect(manager).toContain(">" + label + "<");
  });

  it("gates NAV updates to money market funds and deletion to empty drafts", () => {
    expect(manager).toContain('selected?.assetType === "mmf"');
    expect(manager).toContain("Number(selected.portfolio.quantity) === 0");
    expect(manager).toContain("Delete empty draft");
    expect(manager).toContain("Record a sell transaction to close it");
  });

  it("reviews every maintenance action before saving", () => {
    for (const text of ["Review", "Confirm this action", "Confirm and save", "check Holdings and Activity before trying again"]) {
      expect(manager.toLowerCase()).toContain(text.toLowerCase());
    }
    expect(workspace).toContain("<HoldingManager");
  });

  it("documents the write envelopes without adding Worker routes", () => {
    for (const text of ["POST /api/positions", "PUT /api/positions/{ticker}/nav", "PATCH /api/positions/{ticker}", "DELETE /api/positions/{ticker}"]) {
      expect(docs).toContain(text);
    }
    expect(docs).toContain("DELETE HOLDING");
  });
});

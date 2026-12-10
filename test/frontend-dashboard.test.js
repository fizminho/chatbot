import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("React dashboard overview", () => {
  const dashboard = read("../frontend/src/dashboard/Dashboard.tsx");
  const holdings = read("../frontend/src/dashboard/HoldingsWorkspace.tsx");
  const client = read("../frontend/src/api/dashboard.ts");
  const app = read("../frontend/src/App.tsx");

  it("loads the captured dashboard endpoint on the current origin", () => {
    expect(client).toContain('fetch("/api/dashboard"');
    expect(client).toContain('credentials: "same-origin"');
    expect(client).not.toContain("sembang.binalah.com");
    expect(dashboard).toContain("loadDashboard(controller.signal)");
  });

  it("keeps incomplete combined valuation unavailable and native wallets separate", () => {
    expect(dashboard).toContain("combined.valuationComplete && combined.totalValueMyr !== null");
    expect(dashboard).toContain("Native currency balances");
    expect(dashboard).toContain('money(item.cash, item.currency)');
    expect(dashboard).toContain('"Unavailable"');
  });

  it("renders a read-only holding snapshot with loading, error and empty states", () => {
    for (const text of ["Loading portfolio dashboard", "Dashboard unavailable", "Refresh"]) {
      expect(dashboard).toContain(text);
    }
    expect(holdings).toContain("No holdings yet");
    expect(holdings).toContain("Holdings and trades");
    expect(dashboard).not.toContain('method: "POST"');
    expect(dashboard).not.toContain("tradePosition");
    expect(app).toContain("<Dashboard onOpenPosition={openPosition} />");
  });
});

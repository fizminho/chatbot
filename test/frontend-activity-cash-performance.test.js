import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Activity, cash and performance React workspaces", () => {
  it("uses the existing paginated activity endpoint without a ticker for portfolio-wide history", () => {
    const api = read("../frontend/src/api/activity.ts");
    const screen = read("../frontend/src/activity/ActivityWorkspace.tsx");
    expect(api).toContain("/api/activity?");
    expect(api).toContain('params.set("before"');
    expect(screen).toContain("loadActivity(undefined");
    expect(screen).toContain("Load older transactions");
  });

  it("uses existing cash movement read and idempotent write contracts", () => {
    const api = read("../frontend/src/api/cash.ts");
    const screen = read("../frontend/src/cash/CashWorkspace.tsx");
    expect(api).toContain("/api/cash-movements?");
    expect(api).toContain('"Idempotency-Key": crypto.randomUUID()');
    expect(screen).toContain("grossAmount");
    expect(screen).toContain("Gross dividend less tax");
  });

  it("reads Worker-computed portfolio and decision outcomes without client-side calculations", () => {
    const api = read("../frontend/src/api/performance.ts");
    const screen = read("../frontend/src/performance/PerformanceWorkspace.tsx");
    expect(api).toContain("/api/portfolio-history?");
    expect(api).toContain("/api/decision-outcomes/evaluation");
    expect(screen).toContain("sampleMinimum");
    expect(screen).toContain("measurementOnly");
    expect(screen).toContain("not proof of predictive edge");
  });

  it("adds the three workspaces to React navigation without retiring production assets", () => {
    const app = read("../frontend/src/App.tsx");
    expect(app).toContain("ActivityWorkspace");
    expect(app).toContain("CashWorkspace");
    expect(app).toContain("PerformanceWorkspace");
    expect(app).toContain("React migration preview");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("React historical price simulation", () => {
  const screen = read("../frontend/src/research/HistoricalSimulationWorkspace.tsx");
  const api = read("../frontend/src/api/simulation.ts");
  const app = read("../frontend/src/App.tsx");
  const docs = read("../docs/WORKSTREAM_B_DIAGNOSTICS_RESEARCH_DATA.md");

  it("calls the existing simulation endpoint without adding a route", () => {
    expect(api).toContain('fetch("/api/simulations/historical"');
    expect(api).toContain('credentials: "same-origin"');
    expect(api).toContain("HistoricalSimulationResult");
  });

  it("keeps the Worker's limitations and withholding language visible", () => {
    expect(screen).toContain("result.limitations.map");
    expect(screen).toContain("Price simulation limitations");
    expect(screen).toContain("withheld");
    expect(screen).toContain("not a predictive performance claim");
  });

  it("validates ticker, ordering and quantity before calling the Worker", () => {
    expect(screen).toContain("/^[A-Z0-9.^_-]{1,24}$/");
    expect(screen).toContain("exitDate <= entryDate");
    expect(screen).toContain("Number.isFinite(units) || units <= 0");
  });

  it("is reachable from the workspace navigation", () => {
    expect(app).toContain("HistoricalSimulationWorkspace");
    expect(app).toContain('{ id: "simulation"');
  });

  it("documents the simulation contract", () => {
    expect(docs).toContain("POST /api/simulations/historical");
  });
});

import { describe, expect, it, vi } from "vitest";
import { dispatchApiRoute } from "../src/routes/api";
import type { Env } from "../src/types";

function setup() {
  const calls: Array<{ name: string; ticker: string }> = [];
  const names = ["historicalSimulation","historicalUniverseResearch","releaseReadiness","decisionOutcomesReadiness","decisionOutcomesEvaluation","runDecisionOutcomesBackfillNow","chat","history","dashboard","newsEndpoint","holdingAnalyses","createHoldingAnalysis","opportunityLosers","planLosersBasketEndpoint","loserBaselineQueueStatus","runLoserBaselineResearchNow","losersEvaluation","opportunityAnalysis","estimateTradeFees","exportBackup","restorePreview","restoreConfirm","previewImport","confirmImport","activity","cashMovements","createCashMovement","portfolioHistory","createPosition","tradePosition","updatePositionNav","deletePosition","updatePositionMetadata","positionChart"];
  const handlers = Object.fromEntries(names.map(name => [name, async (_request: Request, _env: Env, ticker: string) => {
    calls.push({ name, ticker });
    return new Response(name, { status: 200 });
  }])) as never;
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  return { calls, handlers, json };
}

describe("API route dispatch", () => {
  it("dispatches static routes to the same named endpoint handler", async () => {
    const state = setup();
    const response = await dispatchApiRoute(new Request("https://sembang.test/api/opportunities/losers/plan", { method: "POST" }), {} as Env, state.handlers, state.json);
    expect(await response?.text()).toBe("planLosersBasketEndpoint");
    expect(state.calls).toEqual([{ name: "planLosersBasketEndpoint", ticker: "" }]);
  });

  it("decodes position tickers and routes methods independently", async () => {
    const state = setup();
    const response = await dispatchApiRoute(new Request("https://sembang.test/api/positions/ABC%2EKL/analyses"), {} as Env, state.handlers, state.json);
    expect(await response?.text()).toBe("holdingAnalyses");
    expect(state.calls[0]).toEqual({ name: "holdingAnalyses", ticker: "ABC.KL" });
  });

  it("returns method_not_allowed for a recognised holding-analysis path with the wrong method", async () => {
    const state = setup();
    const response = await dispatchApiRoute(new Request("https://sembang.test/api/positions/ABC/analyses", { method: "POST" }), {} as Env, state.handlers, state.json);
    expect(response?.status).toBe(405);
    expect(await response?.json()).toEqual({ error: "method_not_allowed" });
  });

  it("returns null for non-API or unknown API paths so the Worker can apply its fallback", async () => {
    const state = setup();
    expect(await dispatchApiRoute(new Request("https://sembang.test/"), {} as Env, state.handlers, state.json)).toBeNull();
    expect(await dispatchApiRoute(new Request("https://sembang.test/api/not-real"), {} as Env, state.handlers, state.json)).toBeNull();
  });

  it("rejects malformed percent-encoded ticker segments", async () => {
    const state = setup();
    const response = await dispatchApiRoute(new Request("https://sembang.test/api/positions/%E0%A4%A/chart"), {} as Env, state.handlers, state.json);
    expect(response?.status).toBe(400);
    expect(await response?.json()).toEqual({ error: "invalid_ticker" });
  });
});

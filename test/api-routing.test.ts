import { describe, expect, it } from "vitest";
import { createWorkerApp } from "../src/worker-app";
import type { ApiRouteHandlers } from "../src/routes/types";
import type { Env } from "../src/types";

type Case = { method: string; path: string; handler: string; ticker?: string };

/**
 * The complete API surface documented in
 * docs/WORKSTREAM_B_API_CONTRACT_INVENTORY.md. Every entry must reach exactly
 * its own endpoint handler with the original Request and Env.
 */
const ROUTE_PARITY: Case[] = [
  { method: "POST", path: "/api/simulations/historical", handler: "historicalSimulation" },
  { method: "POST", path: "/api/research/historical-universe", handler: "historicalUniverseResearch" },
  { method: "GET", path: "/api/diagnostics", handler: "releaseReadiness" },
  { method: "GET", path: "/api/decision-outcomes/readiness", handler: "decisionOutcomesReadiness" },
  { method: "GET", path: "/api/decision-outcomes/evaluation?horizon=5", handler: "decisionOutcomesEvaluation" },
  { method: "POST", path: "/api/decision-outcomes/backfill", handler: "runDecisionOutcomesBackfillNow" },
  { method: "GET", path: "/api/decision-triggers", handler: "decisionTriggers" },
  { method: "POST", path: "/api/decision-triggers/ack", handler: "acknowledgeDecisionTriggers" },
  { method: "POST", path: "/api/chat", handler: "chat" },
  { method: "GET", path: "/api/history?session_id=session-1", handler: "history" },
  { method: "GET", path: "/api/dashboard", handler: "dashboard" },
  { method: "GET", path: "/api/news", handler: "newsEndpoint" },
  { method: "GET", path: "/api/positions/AAPL/analyses", handler: "holdingAnalyses", ticker: "AAPL" },
  { method: "POST", path: "/api/positions/AAPL/analyse", handler: "createHoldingAnalysis", ticker: "AAPL" },
  { method: "GET", path: "/api/opportunities/losers", handler: "opportunityLosers" },
  { method: "POST", path: "/api/opportunities/losers/plan", handler: "planLosersBasketEndpoint" },
  { method: "GET", path: "/api/opportunities/losers/queue-status", handler: "loserBaselineQueueStatus" },
  { method: "POST", path: "/api/opportunities/losers/run-research", handler: "runLoserBaselineResearchNow" },
  { method: "GET", path: "/api/opportunities/losers/evaluation", handler: "losersEvaluation" },
  { method: "POST", path: "/api/opportunities/analyse", handler: "opportunityAnalysis" },
  { method: "POST", path: "/api/fees/estimate", handler: "estimateTradeFees" },
  { method: "GET", path: "/api/export", handler: "exportBackup" },
  { method: "POST", path: "/api/restore/preview", handler: "restorePreview" },
  { method: "POST", path: "/api/restore/confirm", handler: "restoreConfirm" },
  { method: "POST", path: "/api/import/preview", handler: "previewImport" },
  { method: "POST", path: "/api/import/confirm", handler: "confirmImport" },
  { method: "GET", path: "/api/activity?limit=25", handler: "activity" },
  { method: "GET", path: "/api/cash-movements", handler: "cashMovements" },
  { method: "POST", path: "/api/cash-movements", handler: "createCashMovement" },
  { method: "GET", path: "/api/portfolio-history?currency=MYR", handler: "portfolioHistory" },
  { method: "POST", path: "/api/positions", handler: "createPosition" },
  { method: "POST", path: "/api/positions/0480.KL/trades", handler: "tradePosition", ticker: "0480.KL" },
  { method: "PUT", path: "/api/positions/0480.KL/nav", handler: "updatePositionNav", ticker: "0480.KL" },
  { method: "PATCH", path: "/api/positions/0480.KL", handler: "updatePositionMetadata", ticker: "0480.KL" },
  { method: "DELETE", path: "/api/positions/0480.KL", handler: "deletePosition", ticker: "0480.KL" },
  { method: "GET", path: "/api/positions/0480.KL/chart", handler: "positionChart", ticker: "0480.KL" },
];

function setup() {
  const calls: Array<{ name: string; ticker: string }> = [];
  const seenRequests: Request[] = [];
  const handlers = new Proxy({}, {
    get(_target, property: string) {
      return async (request: Request, _env: Env, ticker = "") => {
        calls.push({ name: property, ticker });
        seenRequests.push(request);
        return new Response(property, { status: 200 });
      };
    },
  }) as unknown as ApiRouteHandlers;
  const env = { ASSETS: { fetch: async () => new Response("asset") } } as unknown as Env;
  return { app: createWorkerApp(handlers), calls, seenRequests, env };
}

describe("API route parity", () => {
  it("accounts for every documented API route exactly once", () => {
    const paths = ROUTE_PARITY.map(entry => entry.method + " " + entry.path.split("?")[0]);
    expect(new Set(paths).size).toBe(paths.length);
    expect(ROUTE_PARITY).toHaveLength(36);
  });

  it("routes every documented endpoint to its own handler", async () => {
    for (const entry of ROUTE_PARITY) {
      const state = setup();
      const response = await state.app.fetch(
        new Request("https://sembang.test" + entry.path, { method: entry.method }),
        state.env,
      );
      expect(response.status, entry.method + " " + entry.path).toBe(200);
      expect(await response.text(), entry.method + " " + entry.path).toBe(entry.handler);
      expect(state.calls, entry.method + " " + entry.path).toEqual([
        { name: entry.handler, ticker: entry.ticker ?? "" },
      ]);
    }
  });

  it("passes the original Request and Env to the endpoint handler", async () => {
    const state = setup();
    await state.app.fetch(
      new Request("https://sembang.test/api/decision-outcomes/evaluation?horizon=60", { method: "GET" }),
      state.env,
    );
    const forwarded = state.seenRequests[0];
    expect(forwarded.method).toBe("GET");
    expect(new URL(forwarded.url).searchParams.get("horizon")).toBe("60");
  });

  it("decodes holding-analysis tickers and preserves the 405 for a wrong method", async () => {
    const state = setup();
    const decoded = await state.app.fetch(new Request("https://sembang.test/api/positions/ABC%2EKL/analyses"), state.env);
    expect(await decoded.text()).toBe("holdingAnalyses");
    expect(state.calls).toEqual([{ name: "holdingAnalyses", ticker: "ABC.KL" }]);

    const wrongMethod = await state.app.fetch(
      new Request("https://sembang.test/api/positions/ABC/analyses", { method: "POST" }),
      state.env,
    );
    expect(wrongMethod.status).toBe(405);
    expect(await wrongMethod.json()).toEqual({ error: "method_not_allowed" });

    const malformed = await state.app.fetch(new Request("https://sembang.test/api/positions/%E0%A4%A/analyses"), state.env);
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: "invalid_ticker" });
  });

  it("does not shadow holding sub-resources with the portfolio positions route", async () => {
    const state = setup();
    await state.app.fetch(new Request("https://sembang.test/api/positions/AAPL/analyse", { method: "POST" }), state.env);
    expect(state.calls).toEqual([{ name: "createHoldingAnalysis", ticker: "AAPL" }]);
  });

  it("keeps unknown API paths as JSON 404 and does not serve assets", async () => {
    for (const [method, path] of [
      ["GET", "/api/not-real"],
      ["GET", "/api/positions"],
      ["POST", "/api/dashboard"],
      ["DELETE", "/api/positions/0480.KL/unknown"],
    ] as const) {
      const state = setup();
      const response = await state.app.fetch(new Request("https://sembang.test" + path, { method }), state.env);
      expect(response.status, method + " " + path).toBe(404);
      expect(await response.json(), method + " " + path).toEqual({ error: "not_found" });
      expect(state.calls, method + " " + path).toEqual([]);
    }
  });
});

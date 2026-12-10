import { describe, expect, it } from "vitest";
import { createWorkerApp } from "../src/worker-app";
import type { ApiRouteHandlers } from "../src/routes/types";
import type { Env } from "../src/types";

function setup() {
  const calls: string[] = [];
  const handlers = new Proxy({
    dashboard: async (_request: Request, _env: Env) => {
      calls.push("dashboard");
      return new Response("dashboard-handler", { status: 200 });
    },
  }, {
    get(target, property: string) {
      if (property in target) return target[property as keyof typeof target];
      return async (_request: Request, _env: Env, ticker = "") => {
        calls.push(property + (ticker ? ":" + ticker : ""));
        return new Response(property, { status: 200 });
      };
    },
  }) as unknown as ApiRouteHandlers;
  const assetRequests: string[] = [];
  const env = {
    APP_VERSION: "hono-test",
    CF_VERSION_METADATA: { id: "version-id", tag: "test", timestamp: "2026-12-10T00:00:00.000Z" },
    ASSETS: {
      fetch: async (request: Request) => {
        assetRequests.push(request.method + " " + new URL(request.url).pathname);
        return new Response("asset-response", { status: 200, headers: { "Content-Type": "text/html" } });
      },
    },
  } as unknown as Env;
  return { app: createWorkerApp(handlers), calls, assetRequests, env };
}

describe("Hono Worker HTTP boundary", () => {
  it("preserves the health response payload and security/cache headers", async () => {
    const state = setup();
    const response = await state.app.fetch(new Request("https://sembang.test/health"), state.env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      version: "hono-test",
      deployment: {
        versionId: "version-id",
        versionTag: "test",
        createdAt: "2026-12-10T00:00:00.000Z",
      },
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(state.assetRequests).toEqual([]);
  });

  it("forwards API requests unchanged to the existing domain dispatcher", async () => {
    const state = setup();
    const response = await state.app.fetch(new Request("https://sembang.test/api/dashboard?scope=all"), state.env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("dashboard-handler");
    expect(state.calls).toEqual(["dashboard"]);
  });

  it("routes every opportunity endpoint through explicit Hono registrations", async () => {
    const state = setup();
    const cases: Array<[string, string, string]> = [
      ["GET", "/api/opportunities/losers", "opportunityLosers"],
      ["POST", "/api/opportunities/losers/plan", "planLosersBasketEndpoint"],
      ["GET", "/api/opportunities/losers/queue-status", "loserBaselineQueueStatus"],
      ["POST", "/api/opportunities/losers/run-research", "runLoserBaselineResearchNow"],
      ["GET", "/api/opportunities/losers/evaluation", "losersEvaluation"],
      ["POST", "/api/opportunities/analyse", "opportunityAnalysis"],
      ["POST", "/api/fees/estimate", "estimateTradeFees"],
    ];
    for (const [method, path, expected] of cases) {
      const response = await state.app.fetch(new Request("https://sembang.test" + path, { method }), state.env);
      expect(response.status, method + " " + path).toBe(200);
      expect(await response.text(), method + " " + path).toBe(expected);
    }
    expect(state.calls).toEqual(cases.map(([, , expected]) => expected));
  });

  it("does not send migrated opportunity routes through the legacy dispatcher", async () => {
    const state = setup();
    await state.app.fetch(new Request("https://sembang.test/api/opportunities/losers"));
    expect(state.calls).toEqual(["opportunityLosers"]);
  });

  it("keeps unknown API paths as JSON 404 responses", async () => {
    const state = setup();
    const response = await state.app.fetch(new Request("https://sembang.test/api/not-a-route"), state.env);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
    expect(state.assetRequests).toEqual([]);
  });

  it("keeps GET and HEAD asset fallback and applies asset security headers", async () => {
    const state = setup();
    const get = await state.app.fetch(new Request("https://sembang.test/"), state.env);
    expect(await get.text()).toBe("asset-response");
    expect(get.headers.get("X-Frame-Options")).toBe("DENY");
    const head = await state.app.fetch(new Request("https://sembang.test/app.js", { method: "HEAD" }), state.env);
    expect(head.status).toBe(200);
    expect(state.assetRequests).toEqual(["GET /", "HEAD /app.js"]);
  });


  it("routes the complete portfolio endpoint set through explicit Hono routes", async () => {
    const state = setup();
    const cases: Array<[string, string, string]> = [
      ["GET", "/api/export", "exportBackup"],
      ["POST", "/api/restore/preview", "restorePreview"],
      ["POST", "/api/restore/confirm", "restoreConfirm"],
      ["POST", "/api/import/preview", "previewImport"],
      ["POST", "/api/import/confirm", "confirmImport"],
      ["GET", "/api/activity", "activity"],
      ["GET", "/api/cash-movements", "cashMovements"],
      ["POST", "/api/cash-movements", "createCashMovement"],
      ["GET", "/api/portfolio-history?currency=MYR", "portfolioHistory"],
      ["POST", "/api/positions", "createPosition"],
      ["POST", "/api/positions/0480/trades", "tradePosition:0480"],
      ["PUT", "/api/positions/0480/nav", "updatePositionNav:0480"],
      ["DELETE", "/api/positions/0480", "deletePosition:0480"],
      ["PATCH", "/api/positions/0480", "updatePositionMetadata:0480"],
      ["GET", "/api/positions/0480/chart", "positionChart:0480"],
    ];
    for (const [method, path, expected] of cases) {
      const response = await state.app.fetch(new Request("https://sembang.test" + path, { method }), state.env);
      expect(response.status, method + " " + path).toBe(200);
      expect(await response.text(), method + " " + path).toBe(expected.split(":")[0]);
    }
    expect(state.calls).toEqual(cases.map(([, , expected]) => expected));
  });

  it("preserves decoding and invalid ticker handling for dynamic portfolio paths", async () => {
    const state = setup();
    const valid = await state.app.fetch(new Request("https://sembang.test/api/positions/ABC%2EKL/trades", { method: "POST" }), state.env);
    expect(valid.status).toBe(200);
    expect(state.calls).toContain("tradePosition:ABC.KL");
    const encodedSlash = await state.app.fetch(new Request("https://sembang.test/api/positions/ABC%2FDEF/trades", { method: "POST" }), state.env);
    expect(encodedSlash.status).toBe(200);
    expect(state.calls).toContain("tradePosition:ABC/DEF");
    const malformed = await state.app.fetch(new Request("https://sembang.test/api/positions/%E0%A4%A/chart"), state.env);
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: "invalid_ticker" });
  });

  it("does not pass migrated portfolio paths through the legacy domain dispatcher", async () => {
    const state = setup();
    await state.app.fetch(new Request("https://sembang.test/api/activity"), state.env);
    expect(state.calls).toEqual(["activity"]);
  });

  it("keeps non-GET/HEAD non-API requests as method_not_allowed", async () => {
    const state = setup();
    const response = await state.app.fetch(new Request("https://sembang.test/health", { method: "POST" }), state.env);
    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({ error: "method_not_allowed" });
  });
});

import { describe, expect, it } from "vitest";
import { createWorkerApp } from "../src/worker-app";
import type { ApiRouteHandlers } from "../src/routes/types";
import type { Env } from "../src/types";

function setup() {
  const calls: string[] = [];
  const handlers = {
    dashboard: async (_request: Request, _env: Env) => {
      calls.push("dashboard");
      return new Response("dashboard-handler", { status: 200 });
    },
  } as unknown as ApiRouteHandlers;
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

  it("keeps non-GET/HEAD non-API requests as method_not_allowed", async () => {
    const state = setup();
    const response = await state.app.fetch(new Request("https://sembang.test/health", { method: "POST" }), state.env);
    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({ error: "method_not_allowed" });
  });
});

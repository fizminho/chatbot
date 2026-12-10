import { Hono } from "hono";
import { dispatchApiRoute } from "./routes/api";
import type { ApiRouteHandlers } from "./routes/types";
import { json, secureAsset } from "./http";
import { registerPortfolioRoutes } from "./routes/portfolio";
import { registerOpportunityRoutes } from "./routes/opportunity-hono";
import type { Env } from "./types";

/**
 * Hono owns the Worker-level HTTP boundary. Existing domain dispatchers and
 * endpoint handlers remain authoritative until their individual route groups
 * are migrated in separately tested slices.
 */
export function createWorkerApp(apiHandlers: ApiRouteHandlers) {
  const app = new Hono<{ Bindings: Env }>();

  // Preserve the previous Worker behaviour: unexpected handler errors escape
  // to the platform rather than being converted into a new JSON error shape.
  app.onError((error) => {
    throw error;
  });

  registerPortfolioRoutes(app, apiHandlers);
  registerOpportunityRoutes(app, apiHandlers);

  app.get("/health", (context) => {
    const env = context.env;
    return json({
      status: "ok",
      version: env.APP_VERSION ?? "unversioned",
      deployment: env.CF_VERSION_METADATA
        ? {
            versionId: env.CF_VERSION_METADATA.id,
            versionTag: env.CF_VERSION_METADATA.tag,
            createdAt: env.CF_VERSION_METADATA.timestamp,
          }
        : null,
    });
  });

  app.all("/api/*", async (context) => {
    const routed = await dispatchApiRoute(context.req.raw, context.env, apiHandlers, json);
    if (routed) return routed;
    return json({ error: "not_found" }, 404);
  });

  app.all("*", async (context) => {
    if (context.req.method === "GET" || context.req.method === "HEAD") {
      return secureAsset(await context.env.ASSETS.fetch(context.req.raw));
    }
    return json({ error: "method_not_allowed" }, 405);
  });

  return app;
}

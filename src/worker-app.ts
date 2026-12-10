import { Hono } from "hono";
import type { ApiRouteHandlers } from "./routes/types";
import { json, secureAsset } from "./http";
import { registerAssistantRoutes } from "./routes/assistant-hono";
import { registerDecisionRoutes } from "./routes/decision-hono";
import { registerPortfolioRoutes } from "./routes/portfolio";
import { registerOpportunityRoutes } from "./routes/opportunity-hono";
import { registerResearchRoutes } from "./routes/research-hono";
import type { Env } from "./types";

/**
 * Hono owns the Worker-level HTTP boundary and every API route is registered
 * explicitly. Endpoint handler functions stay authoritative for their business
 * logic; this module only decides which handler receives a request.
 *
 * Registration order is significant: the assistant holding sub-resources are
 * registered before the portfolio `/api/positions/*` route so that
 * `/api/positions/:ticker/analyses` and `/analyse` win over the portfolio
 * wildcard.
 */
export function createWorkerApp(apiHandlers: ApiRouteHandlers) {
  const app = new Hono<{ Bindings: Env }>();

  // Preserve the previous Worker behaviour: unexpected handler errors escape
  // to the platform rather than being converted into a new JSON error shape.
  app.onError((error) => {
    throw error;
  });

  registerAssistantRoutes(app, apiHandlers);
  registerDecisionRoutes(app, apiHandlers);
  registerResearchRoutes(app, apiHandlers);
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

  app.all("/api/*", () => json({ error: "not_found" }, 404));

  app.all("*", async (context) => {
    if (context.req.method === "GET" || context.req.method === "HEAD") {
      return secureAsset(await context.env.ASSETS.fetch(context.req.raw));
    }
    return json({ error: "method_not_allowed" }, 405);
  });

  return app;
}

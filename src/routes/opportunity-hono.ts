import type { Hono } from "hono";
import type { Env } from "../types";
import type { ApiRouteHandlers } from "./types";

type OpportunityRouteName =
  | "opportunityLosers"
  | "planLosersBasketEndpoint"
  | "loserBaselineQueueStatus"
  | "runLoserBaselineResearchNow"
  | "losersEvaluation"
  | "opportunityAnalysis"
  | "estimateTradeFees";

function opportunityCall(
  request: Request,
  env: Env,
  handlers: ApiRouteHandlers,
  name: OpportunityRouteName,
): Promise<Response> {
  return handlers[name](request, env, "");
}

/** Register opportunity and fee-estimate endpoints directly with Hono. */
export function registerOpportunityRoutes(
  app: Hono<{ Bindings: Env }>,
  handlers: ApiRouteHandlers,
): void {
  app.get("/api/opportunities/losers", c =>
    opportunityCall(c.req.raw, c.env, handlers, "opportunityLosers"));
  app.post("/api/opportunities/losers/plan", c =>
    opportunityCall(c.req.raw, c.env, handlers, "planLosersBasketEndpoint"));
  app.get("/api/opportunities/losers/queue-status", c =>
    opportunityCall(c.req.raw, c.env, handlers, "loserBaselineQueueStatus"));
  app.post("/api/opportunities/losers/run-research", c =>
    opportunityCall(c.req.raw, c.env, handlers, "runLoserBaselineResearchNow"));
  app.get("/api/opportunities/losers/evaluation", c =>
    opportunityCall(c.req.raw, c.env, handlers, "losersEvaluation"));
  app.post("/api/opportunities/analyse", c =>
    opportunityCall(c.req.raw, c.env, handlers, "opportunityAnalysis"));
  app.post("/api/fees/estimate", c =>
    opportunityCall(c.req.raw, c.env, handlers, "estimateTradeFees"));
}

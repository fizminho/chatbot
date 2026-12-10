import type { Context, Hono } from "hono";
import type { Env } from "../types";
import type { ApiRouteHandlers } from "./types";

type WorkerContext = Context<{ Bindings: Env }>;
type DecisionRouteName =
  | "releaseReadiness"
  | "decisionOutcomesReadiness"
  | "decisionOutcomesEvaluation"
  | "runDecisionOutcomesBackfillNow"
  | "decisionTriggers"
  | "acknowledgeDecisionTriggers";

function decisionCall(
  context: WorkerContext,
  handlers: ApiRouteHandlers,
  name: DecisionRouteName,
): Promise<Response> {
  return handlers[name](context.req.raw, context.env, "");
}

/** Register diagnostics and decision-outcome endpoints directly with Hono. */
export function registerDecisionRoutes(
  app: Hono<{ Bindings: Env }>,
  handlers: ApiRouteHandlers,
): void {
  app.get("/api/diagnostics", context => decisionCall(context, handlers, "releaseReadiness"));
  app.get("/api/decision-outcomes/readiness", context =>
    decisionCall(context, handlers, "decisionOutcomesReadiness"));
  app.get("/api/decision-outcomes/evaluation", context =>
    decisionCall(context, handlers, "decisionOutcomesEvaluation"));
  app.post("/api/decision-outcomes/backfill", context =>
    decisionCall(context, handlers, "runDecisionOutcomesBackfillNow"));
  app.get("/api/decision-triggers", context =>
    decisionCall(context, handlers, "decisionTriggers"));
  app.post("/api/decision-triggers/ack", context =>
    decisionCall(context, handlers, "acknowledgeDecisionTriggers"));
}

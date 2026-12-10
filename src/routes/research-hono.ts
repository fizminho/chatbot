import type { Context, Hono } from "hono";
import type { Env } from "../types";
import type { ApiRouteHandlers } from "./types";

type WorkerContext = Context<{ Bindings: Env }>;
type ResearchRouteName = "historicalSimulation" | "historicalUniverseResearch";

function researchCall(
  context: WorkerContext,
  handlers: ApiRouteHandlers,
  name: ResearchRouteName,
): Promise<Response> {
  return handlers[name](context.req.raw, context.env, "");
}

/** Register historical research and simulation endpoints directly with Hono. */
export function registerResearchRoutes(
  app: Hono<{ Bindings: Env }>,
  handlers: ApiRouteHandlers,
): void {
  app.post("/api/simulations/historical", context =>
    researchCall(context, handlers, "historicalSimulation"));
  app.post("/api/research/historical-universe", context =>
    researchCall(context, handlers, "historicalUniverseResearch"));
}

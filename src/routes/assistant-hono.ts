import type { Context, Hono } from "hono";
import type { Env } from "../types";
import { json } from "../http";
import type { ApiRouteHandlers } from "./types";

type WorkerContext = Context<{ Bindings: Env }>;
type AssistantRouteName =
  | "chat"
  | "history"
  | "dashboard"
  | "newsEndpoint"
  | "holdingAnalyses"
  | "createHoldingAnalysis";

function assistantCall(
  context: WorkerContext,
  handlers: ApiRouteHandlers,
  name: AssistantRouteName,
  ticker = "",
): Promise<Response> {
  return handlers[name](context.req.raw, context.env, ticker);
}

/**
 * The legacy dispatcher matched holding sub-resources against the raw path and
 * decoded the ticker itself. Keep that exact behaviour so invalid encodings stay
 * a 400 invalid_ticker response instead of becoming a new error shape.
 */
function holdingTicker(context: WorkerContext): { ticker: string } | { error: Response } {
  const path = new URL(context.req.url).pathname;
  const match = path.match(/^\/api\/positions\/([^/]+)\/(analyses|analyse)$/);
  if (!match) return { error: json({ error: "not_found" }, 404) };
  try {
    return { ticker: decodeURIComponent(match[1]) };
  } catch {
    return { error: json({ error: "invalid_ticker" }, 400) };
  }
}

/** Register assistant, dashboard and news endpoints directly with Hono. */
export function registerAssistantRoutes(
  app: Hono<{ Bindings: Env }>,
  handlers: ApiRouteHandlers,
): void {
  app.post("/api/chat", context => assistantCall(context, handlers, "chat"));
  app.get("/api/history", context => assistantCall(context, handlers, "history"));
  app.get("/api/dashboard", context => assistantCall(context, handlers, "dashboard"));
  app.get("/api/news", context => assistantCall(context, handlers, "newsEndpoint"));

  app.all("/api/positions/:ticker/analyses", context => {
    if (context.req.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const resolved = holdingTicker(context);
    if ("error" in resolved) return resolved.error;
    return assistantCall(context, handlers, "holdingAnalyses", resolved.ticker);
  });

  app.all("/api/positions/:ticker/analyse", context => {
    if (context.req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const resolved = holdingTicker(context);
    if ("error" in resolved) return resolved.error;
    return assistantCall(context, handlers, "createHoldingAnalysis", resolved.ticker);
  });
}

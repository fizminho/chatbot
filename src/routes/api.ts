import type { Env } from "../types";

export type ApiRouteHandler = (request: Request, env: Env, ticker: string) => Promise<Response>;
export type ApiRouteHandlers = Record<string, ApiRouteHandler>;
type JsonResponse = (data: unknown, status?: number) => Response;

/** Routes API requests to domain handlers. A null result means the path is not an API route. */
export async function dispatchApiRoute(
  request: Request,
  env: Env,
  handlers: ApiRouteHandlers,
  json: JsonResponse,
): Promise<Response | null> {
  const url = new URL(request.url);
  const run = (name: string, ticker = "") => handlers[name](request, env, ticker);
  const method = request.method;
  const path = url.pathname;

  if (method === "POST" && path === "/api/simulations/historical") return run("historicalSimulation");
  if (method === "POST" && path === "/api/research/historical-universe") return run("historicalUniverseResearch");
  if (method === "GET" && path === "/api/diagnostics") return run("releaseReadiness");
  if (method === "GET" && path === "/api/decision-outcomes/readiness") return run("decisionOutcomesReadiness");
  if (method === "GET" && path === "/api/decision-outcomes/evaluation") return run("decisionOutcomesEvaluation");
  if (method === "POST" && path === "/api/decision-outcomes/backfill") return run("runDecisionOutcomesBackfillNow");
  if (method === "POST" && path === "/api/chat") return run("chat");
  if (method === "GET" && path === "/api/history") return run("history");
  if (method === "GET" && path === "/api/dashboard") return run("dashboard");
  if (method === "GET" && path === "/api/news") return run("newsEndpoint");

  const holdingAnalysis = path.match(/^\\/api\\/positions\\/([^/]+)\\/(analyses|analyse)$/);
  if (holdingAnalysis) {
    let ticker: string;
    try { ticker = decodeURIComponent(holdingAnalysis[1]); }
    catch { return json({ error: "invalid_ticker" }, 400); }
    if (method === "GET" && holdingAnalysis[2] === "analyses") return run("holdingAnalyses", ticker);
    if (method === "POST" && holdingAnalysis[2] === "analyse") return run("createHoldingAnalysis", ticker);
    return json({ error: "method_not_allowed" }, 405);
  }

  if (method === "GET" && path === "/api/opportunities/losers") return run("opportunityLosers");
  if (method === "POST" && path === "/api/opportunities/losers/plan") return run("planLosersBasketEndpoint");
  if (method === "GET" && path === "/api/opportunities/losers/queue-status") return run("loserBaselineQueueStatus");
  if (method === "POST" && path === "/api/opportunities/losers/run-research") return run("runLoserBaselineResearchNow");
  if (method === "GET" && path === "/api/opportunities/losers/evaluation") return run("losersEvaluation");
  if (method === "POST" && path === "/api/opportunities/analyse") return run("opportunityAnalysis");
  if (method === "POST" && path === "/api/fees/estimate") return run("estimateTradeFees");
  if (method === "GET" && path === "/api/export") return run("exportBackup");
  if (method === "POST" && path === "/api/restore/preview") return run("restorePreview");
  if (method === "POST" && path === "/api/restore/confirm") return run("restoreConfirm");
  if (method === "POST" && path === "/api/import/preview") return run("previewImport");
  if (method === "POST" && path === "/api/import/confirm") return run("confirmImport");
  if (method === "GET" && path === "/api/activity") return run("activity");
  if (method === "GET" && path === "/api/cash-movements") return run("cashMovements");
  if (method === "POST" && path === "/api/cash-movements") return run("createCashMovement");
  if (method === "GET" && path === "/api/portfolio-history") return run("portfolioHistory");
  if (method === "POST" && path === "/api/positions") return run("createPosition");

  const trade = method === "POST" ? path.match(/^\\/api\\/positions\\/([^/]+)\\/trades$/) : null;
  if (trade) {
    try { return run("tradePosition", decodeURIComponent(trade[1])); }
    catch { return json({ error: "invalid_ticker" }, 400); }
  }
  const nav = method === "PUT" ? path.match(/^\\/api\\/positions\\/([^/]+)\\/nav$/) : null;
  if (nav) {
    try { return run("updatePositionNav", decodeURIComponent(nav[1])); }
    catch { return json({ error: "invalid_ticker" }, 400); }
  }
  const remove = method === "DELETE" ? path.match(/^\\/api\\/positions\\/([^/]+)$/) : null;
  if (remove) {
    try { return run("deletePosition", decodeURIComponent(remove[1])); }
    catch { return json({ error: "invalid_ticker" }, 400); }
  }
  const metadata = method === "PATCH" ? path.match(/^\\/api\\/positions\\/([^/]+)$/) : null;
  if (metadata) {
    try { return run("updatePositionMetadata", decodeURIComponent(metadata[1])); }
    catch { return json({ error: "invalid_ticker" }, 400); }
  }
  const chart = method === "GET" ? path.match(/^\\/api\\/positions\\/([^/]+)\\/chart$/) : null;
  if (chart) {
    try { return run("positionChart", decodeURIComponent(chart[1])); }
    catch { return json({ error: "invalid_ticker" }, 400); }
  }
  return null;
}

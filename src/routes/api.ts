import type { Env } from "../types";
import { dispatchResearchRoutes } from "./research";
import { dispatchDecisionRoutes } from "./decision";
import { dispatchAssistantRoutes } from "./assistant";
import { dispatchOpportunityRoutes } from "./opportunities";
import { dispatchPortfolioRoutes } from "./portfolio";
import type { ApiRouteHandlers, JsonResponse } from "./types";

/** Routes API requests through domain modules. A null result means no module matched. */
export async function dispatchApiRoute(request: Request, env: Env, handlers: ApiRouteHandlers, json: JsonResponse): Promise<Response | null> {
 const context={request,env,handlers,json};
 return await dispatchResearchRoutes(context)
  ?? await dispatchDecisionRoutes(context)
  ?? await dispatchAssistantRoutes(context)
  ?? await dispatchOpportunityRoutes(context)
  ?? await dispatchPortfolioRoutes(context);
}

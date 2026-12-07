import { routeCall, type RouteContext } from "./types";
export async function dispatchDecisionRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/diagnostics")return routeCall(context,"releaseReadiness");
 if(method==="GET"&&path==="/api/decision-outcomes/readiness")return routeCall(context,"decisionOutcomesReadiness");
 if(method==="GET"&&path==="/api/decision-outcomes/evaluation")return routeCall(context,"decisionOutcomesEvaluation");
 if(method==="POST"&&path==="/api/decision-outcomes/backfill")return routeCall(context,"runDecisionOutcomesBackfillNow");
 return null;
}

import { routeCall, type RouteContext } from "./types";
export async function dispatchOpportunityRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/opportunities/losers")return routeCall(context,"opportunityLosers");
 if(method==="POST"&&path==="/api/opportunities/losers/plan")return routeCall(context,"planLosersBasketEndpoint");
 if(method==="GET"&&path==="/api/opportunities/losers/queue-status")return routeCall(context,"loserBaselineQueueStatus");
 if(method==="POST"&&path==="/api/opportunities/losers/run-research")return routeCall(context,"runLoserBaselineResearchNow");
 if(method==="GET"&&path==="/api/opportunities/losers/evaluation")return routeCall(context,"losersEvaluation");
 if(method==="POST"&&path==="/api/opportunities/analyse")return routeCall(context,"opportunityAnalysis");
 if(method==="POST"&&path==="/api/fees/estimate")return routeCall(context,"estimateTradeFees");
 return null;
}

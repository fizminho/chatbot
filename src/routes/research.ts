import { routeCall, type RouteContext } from "./types";
export async function dispatchResearchRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="POST"&&path==="/api/simulations/historical")return routeCall(context,"historicalSimulation");
 if(method==="POST"&&path==="/api/research/historical-universe")return routeCall(context,"historicalUniverseResearch");
 return null;
}

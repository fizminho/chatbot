import { routeCall, type RouteContext } from "./types";
export async function dispatchAssistantRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="POST"&&path==="/api/chat")return routeCall(context,"chat");
 if(method==="GET"&&path==="/api/history")return routeCall(context,"history");
 if(method==="GET"&&path==="/api/dashboard")return routeCall(context,"dashboard");
 if(method==="GET"&&path==="/api/news")return routeCall(context,"newsEndpoint");
 const match=path.match(/^\/api\/positions\/([^/]+)\/(analyses|analyse)$/);
 if(match){let ticker:string;try{ticker=decodeURIComponent(match[1]);}catch{return context.json({error:"invalid_ticker"},400);}
  if(method==="GET"&&match[2]==="analyses")return routeCall(context,"holdingAnalyses",ticker);
  if(method==="POST"&&match[2]==="analyse")return routeCall(context,"createHoldingAnalysis",ticker);
  return context.json({error:"method_not_allowed"},405);
 }
 return null;
}

import { routeCall, type RouteContext } from "./types";
export async function dispatchPortfolioRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/export")return routeCall(context,"exportBackup");
 if(method==="POST"&&path==="/api/restore/preview")return routeCall(context,"restorePreview");
 if(method==="POST"&&path==="/api/restore/confirm")return routeCall(context,"restoreConfirm");
 if(method==="POST"&&path==="/api/import/preview")return routeCall(context,"previewImport");
 if(method==="POST"&&path==="/api/import/confirm")return routeCall(context,"confirmImport");
 if(method==="GET"&&path==="/api/activity")return routeCall(context,"activity");
 if(method==="GET"&&path==="/api/cash-movements")return routeCall(context,"cashMovements");
 if(method==="POST"&&path==="/api/cash-movements")return routeCall(context,"createCashMovement");
 if(method==="GET"&&path==="/api/portfolio-history")return routeCall(context,"portfolioHistory");
 if(method==="POST"&&path==="/api/positions")return routeCall(context,"createPosition");
 const dynamic = method==="POST" ? path.match(/^\/api\/positions\/([^/]+)\/trades$/) : null;
 if(dynamic){try{return routeCall(context,"tradePosition",decodeURIComponent(dynamic[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const nav = method==="PUT" ? path.match(/^\/api\/positions\/([^/]+)\/nav$/) : null;
 if(nav){try{return routeCall(context,"updatePositionNav",decodeURIComponent(nav[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const remove = method==="DELETE" ? path.match(/^\/api\/positions\/([^/]+)$/) : null;
 if(remove){try{return routeCall(context,"deletePosition",decodeURIComponent(remove[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const metadata = method==="PATCH" ? path.match(/^\/api\/positions\/([^/]+)$/) : null;
 if(metadata){try{return routeCall(context,"updatePositionMetadata",decodeURIComponent(metadata[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const chart = method==="GET" ? path.match(/^\/api\/positions\/([^/]+)\/chart$/) : null;
 if(chart){try{return routeCall(context,"positionChart",decodeURIComponent(chart[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 return null;
}

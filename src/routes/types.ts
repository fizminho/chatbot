import type { Env } from "../types";
export type ApiRouteHandler = (request: Request, env: Env, ticker: string) => Promise<Response>;
export type ApiRouteHandlers = Record<string, ApiRouteHandler>;
export type JsonResponse = (data: unknown, status?: number) => Response;
export type RouteContext = { request: Request; env: Env; handlers: ApiRouteHandlers; json: JsonResponse };
export const routeCall = (context: RouteContext, name: string, ticker = "") => context.handlers[name](context.request, context.env, ticker);

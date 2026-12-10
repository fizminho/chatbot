import type { Env } from "../types";
export type ApiRouteHandler = (request: Request, env: Env, ticker: string) => Promise<Response>;
export type ApiRouteHandlers = Record<string, ApiRouteHandler>;

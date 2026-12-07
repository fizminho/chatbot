import { authenticateAccess, isAccessConfigured } from "./auth";
import { consumeChatRateLimit } from "./rate-limit";
import { json } from "./http";
import type { Env } from "./types";

const RATE_LIMIT_PER_HOUR = 30;

export async function requireAccess(request: Request, env: Env): Promise<{ subject: string } | Response> {
  if (!isAccessConfigured(env)) return json({ error: "authentication_not_configured" }, 503);
  const user = await authenticateAccess(request, env);
  return user ?? json({ error: "unauthorized" }, 401);
}

export async function rateLimit(env: Env, subject: string): Promise<Response | null> {
  if (!env.DB) return json({ error: "rate_limit_storage_not_configured" }, 503);
  try {
    const decision = await consumeChatRateLimit(env.DB, subject, Date.now(), RATE_LIMIT_PER_HOUR);
    return decision.allowed ? null : json({ error: "rate_limit_exceeded" }, 429);
  } catch (error) {
    console.error("Atomic chat rate limiting failed closed", error);
    return json({ error: "rate_limit_unavailable" }, 503);
  }
}

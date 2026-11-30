import type { D1Database } from "../types";

export interface GeminiRateLimitResult {
  limited: boolean;
  retryAfterSeconds: number;
}

/** Atomic per-user hourly quota using D1's conditional UPSERT. */
export async function consumeGeminiRateLimit(
  db: D1Database,
  subject: string,
  now = Date.now(),
  limit = 10,
): Promise<GeminiRateLimitResult> {
  const windowMs = 60 * 60 * 1000;
  const windowStartedAt = Math.floor(now / windowMs) * windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowStartedAt + windowMs - now) / 1000));

  await db.prepare("DELETE FROM gemini_request_limits WHERE expires_at<?").bind(now).run();
  const row = await db.prepare(
    "INSERT INTO gemini_request_limits (user_subject,window_started_at,request_count,expires_at) VALUES (?,?,1,?) " +
    "ON CONFLICT(user_subject,window_started_at) DO UPDATE SET " +
    "request_count=gemini_request_limits.request_count+1,expires_at=excluded.expires_at " +
    "WHERE gemini_request_limits.request_count<? RETURNING request_count"
  ).bind(subject, windowStartedAt, windowStartedAt + windowMs * 2, limit)
    .first<{ request_count: number }>();

  return row
    ? { limited: false, retryAfterSeconds: 0 }
    : { limited: true, retryAfterSeconds };
}

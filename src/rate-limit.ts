import type { D1Database } from "./types";

export interface RateLimitDecision {
  allowed: boolean;
  count: number;
}

const HOUR_MS = 60 * 60 * 1000;
const COUNTER_TTL_SECONDS = 2 * 60 * 60;

/**
 * Atomically consumes one request from a per-subject hourly bucket.
 * The subject is hashed before persistence so Access subject identifiers are
 * not stored in the rate-limit table.
 */
export async function consumeChatRateLimit(
  db: D1Database,
  subject: string,
  nowMs = Date.now(),
  limit = 30,
): Promise<RateLimitDecision> {
  if (!subject.trim() || !Number.isFinite(nowMs) || !Number.isInteger(limit) || limit < 1) {
    throw new Error("Invalid chat rate-limit input.");
  }

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(subject),
  );
  const subjectHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const hourBucket = Math.floor(nowMs / HOUR_MS);
  const expiresAt = (hourBucket + 2) * 3600;

  const row = await db.prepare(`
    INSERT INTO chat_rate_limit_counters(subject_hash, hour_bucket, request_count, expires_at)
    VALUES(?, ?, 1, ?)
    ON CONFLICT(subject_hash, hour_bucket) DO UPDATE SET
      request_count = chat_rate_limit_counters.request_count + 1,
      expires_at = excluded.expires_at
    RETURNING request_count
  `).bind(subjectHash, hourBucket, expiresAt).first<{ request_count: number }>();

  if (!row || !Number.isInteger(row.request_count) || row.request_count < 1) {
    throw new Error("Chat rate-limit counter could not be read.");
  }

  return { allowed: row.request_count <= limit, count: row.request_count };
}

/** Remove expired hourly buckets during scheduled maintenance. */
export async function cleanupExpiredChatRateLimits(
  db: D1Database,
  nowMs = Date.now(),
): Promise<number> {
  if (!Number.isFinite(nowMs)) throw new Error("Invalid cleanup timestamp.");
  const nowSeconds = Math.floor(nowMs / 1000);
  const result = await db.prepare(
    "DELETE FROM chat_rate_limit_counters WHERE expires_at <= ?",
  ).bind(nowSeconds).run();
  return result.meta?.changes ?? 0;
}

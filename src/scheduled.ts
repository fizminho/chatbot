import type { Env, D1Database } from "./types";

export interface ScheduledControllerLike { scheduledTime: number; cron: string }
export interface ExecutionContextLike { waitUntil(promise: Promise<unknown>): void }

export interface ScheduledDependencies {
  cleanupExpiredChatRateLimits(db: D1Database, now: number): Promise<unknown>;
  runLoserResearchBackfill(env: Env, now: number): Promise<unknown>;
  runDailyPortfolioSnapshot(env: Env, now: number): Promise<unknown>;
  /** Optional: leases and assesses a small batch of queued decliners; a no-op when the queue is empty. */
  drainLoserQueue?(env: Env, now: number): Promise<unknown>;
}

export const LOSER_QUEUE_DRAIN_CRON = "* * * * *";

/** Keep cron dispatch explicit and testable. The exact numeric cron is a Worker config contract. */
export function dispatchScheduled(controller: ScheduledControllerLike, env: Env, ctx: ExecutionContextLike, dependencies: ScheduledDependencies): void {
  ctx.waitUntil((async () => {
    if (controller.cron === LOSER_QUEUE_DRAIN_CRON) {
      // Per-minute background drain: skip cleanup and snapshots so an empty queue costs one D1 statement.
      if (env.DB && dependencies.drainLoserQueue) await dependencies.drainLoserQueue(env, controller.scheduledTime);
      return;
    }
    if (env.DB) await dependencies.cleanupExpiredChatRateLimits(env.DB, controller.scheduledTime);
    if (controller.cron === "30 9 * * 1-5") {
      await dependencies.runLoserResearchBackfill(env, controller.scheduledTime);
    } else {
      await dependencies.runDailyPortfolioSnapshot(env, controller.scheduledTime);
    }
  })());
}

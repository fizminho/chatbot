import { dispatchApiRoute } from "./routes/api";
import {
  historicalSimulationEndpoint as historicalSimulation,
  historicalUniverseResearchEndpoint as historicalUniverseResearch,
} from "./routes/research";
import {
  createPositionEndpoint as createPosition,
  tradePositionEndpoint as tradePosition,
  updatePositionNavEndpoint as updatePositionNav,
  deletePositionEndpoint as deletePosition,
  updatePositionMetadataEndpoint as updatePositionMetadata,
  positionChartEndpoint as positionChart,
  activityEndpoint as activity,
  cashMovementsEndpoint as cashMovements,
  createCashMovementEndpoint as createCashMovement,
  portfolioHistoryEndpoint as portfolioHistory,
  exportBackupEndpoint as exportBackup,
  restorePreviewEndpoint as restorePreview,
  restoreConfirmEndpoint as restoreConfirm,
  previewImportEndpoint as previewImport,
  confirmImportEndpoint as confirmImport,
} from "./routes/portfolio";
import {
  opportunityLosersEndpoint as opportunityLosers,
  planLosersBasketEndpoint,
  opportunityAnalysisEndpoint as opportunityAnalysis,
  estimateTradeFeesEndpoint as estimateTradeFees,
  loserBaselineQueueStatusEndpoint as loserBaselineQueueStatus,
  losersEvaluationEndpoint as losersEvaluation,
  createRunLoserBaselineResearchHandler,
} from "./routes/opportunities";
import {
  releaseReadinessEndpoint as releaseReadiness,
  runDecisionOutcomesBackfillNowEndpoint as runDecisionOutcomesBackfillNow,
  decisionOutcomesReadinessEndpoint as decisionOutcomesReadiness,
  decisionOutcomesEvaluationEndpoint as decisionOutcomesEvaluation,
  decisionTriggersEndpoint as decisionTriggers,
  acknowledgeDecisionTriggersEndpoint as acknowledgeDecisionTriggers,
} from "./routes/decision";
import {
  historyEndpoint as history,
  newsEndpoint,
  dashboardEndpoint as dashboard,
  chatEndpoint as chat,
  holdingAnalysesEndpoint as holdingAnalyses,
  createHoldingAnalysisEndpoint as createHoldingAnalysis,
} from "./routes/assistant";
import { runLoserResearchBackfill } from "./jobs/losers";
import { runDailyPortfolioSnapshot } from "./jobs/portfolio-snapshot";
import { dispatchScheduled, type ScheduledControllerLike, type ExecutionContextLike } from "./scheduled";
import { cleanupExpiredChatRateLimits } from "./rate-limit";
import { json, secureAsset } from "./http";
import type { Env } from "./types";

const runLoserBaselineResearchNow = createRunLoserBaselineResearchHandler(runLoserResearchBackfill);

const apiHandlers = {
  historicalSimulation,
  historicalUniverseResearch,
  releaseReadiness,
  decisionOutcomesReadiness,
  decisionOutcomesEvaluation,
  runDecisionOutcomesBackfillNow,
  decisionTriggers,
  acknowledgeDecisionTriggers,
  chat,
  history,
  dashboard,
  newsEndpoint,
  holdingAnalyses,
  createHoldingAnalysis,
  opportunityLosers,
  planLosersBasketEndpoint,
  loserBaselineQueueStatus,
  runLoserBaselineResearchNow,
  losersEvaluation,
  opportunityAnalysis,
  estimateTradeFees,
  exportBackup,
  restorePreview,
  restoreConfirm,
  previewImport,
  confirmImport,
  activity,
  cashMovements,
  createCashMovement,
  portfolioHistory,
  createPosition,
  tradePosition,
  updatePositionNav,
  deletePosition,
  updatePositionMetadata,
  positionChart,
};

const scheduledHandlers = {
  cleanupExpiredChatRateLimits,
  runLoserResearchBackfill,
  runDailyPortfolioSnapshot,
  drainLoserQueue: (env: Env, now: number) => runLoserResearchBackfill(env, now, { baselineQueueOnly: true, baselineQueueBatchSize: 12 }),
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        status: "ok",
        version: env.APP_VERSION ?? "unversioned",
        deployment: env.CF_VERSION_METADATA
          ? {
              versionId: env.CF_VERSION_METADATA.id,
              versionTag: env.CF_VERSION_METADATA.tag,
              createdAt: env.CF_VERSION_METADATA.timestamp,
            }
          : null,
      });
    }

    const routed = await dispatchApiRoute(request, env, apiHandlers, json);
    if (routed) return routed;
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    if (request.method === "GET" || request.method === "HEAD") {
      return secureAsset(await env.ASSETS.fetch(request));
    }
    return json({ error: "method_not_allowed" }, 405);
  },

  scheduled(
    controller: ScheduledControllerLike,
    env: Env,
    ctx: ExecutionContextLike,
  ): void {
    dispatchScheduled(controller, env, ctx, scheduledHandlers);
  },
};

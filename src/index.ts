import {dispatchApiRoute} from "./routes/api";
import {runLoserResearchBackfill} from "./jobs/losers";
import {runDailyPortfolioSnapshot} from "./jobs/portfolio-snapshot";
import {historicalSimulationEndpoint as historicalSimulation,historicalUniverseResearchEndpoint as historicalUniverseResearch} from "./routes/research";
import {createPositionEndpoint as createPosition,tradePositionEndpoint as tradePosition,updatePositionNavEndpoint as updatePositionNav,deletePositionEndpoint as deletePosition,updatePositionMetadataEndpoint as updatePositionMetadata,positionChartEndpoint as positionChart} from "./routes/portfolio";
import {opportunityLosersEndpoint as opportunityLosers,createRunLoserBaselineResearchHandler} from "./routes/opportunities";
import {planLosersBasketEndpoint} from "./routes/opportunities";
import {dispatchScheduled,type ScheduledControllerLike,type ExecutionContextLike} from "./scheduled";
import {opportunityAnalysisEndpoint as opportunityAnalysis} from "./routes/opportunities";
import {estimateTradeFeesEndpoint as estimateTradeFees,loserBaselineQueueStatusEndpoint as loserBaselineQueueStatus,losersEvaluationEndpoint as losersEvaluation} from "./routes/opportunities";
import {activityEndpoint as activity,cashMovementsEndpoint as cashMovements,createCashMovementEndpoint as createCashMovement,portfolioHistoryEndpoint as portfolioHistory,exportBackupEndpoint as exportBackup,restorePreviewEndpoint as restorePreview,restoreConfirmEndpoint as restoreConfirm,previewImportEndpoint as previewImport,confirmImportEndpoint as confirmImport} from "./routes/portfolio";
import {releaseReadinessEndpoint as releaseReadiness,runDecisionOutcomesBackfillNowEndpoint as runDecisionOutcomesBackfillNow,decisionOutcomesReadinessEndpoint as decisionOutcomesReadiness,decisionOutcomesEvaluationEndpoint as decisionOutcomesEvaluation} from "./routes/decision";
import {historyEndpoint as history,newsEndpoint,dashboardEndpoint as dashboard,chatEndpoint as chat,holdingAnalysesEndpoint as holdingAnalyses,createHoldingAnalysisEndpoint as createHoldingAnalysis} from "./routes/assistant";
import {cleanupExpiredChatRateLimits} from "./rate-limit";
import {json,secureAsset} from "./http";
import type {Env} from "./types";



const runLoserBaselineResearchNow=createRunLoserBaselineResearchHandler(runLoserResearchBackfill);
export default{async fetch(request:Request,env:Env):Promise<Response>{const u=new URL(request.url);if(request.method==="GET"&&u.pathname==="/health")return json({status:"ok",version:env.APP_VERSION??"unversioned",deployment:env.CF_VERSION_METADATA?{versionId:env.CF_VERSION_METADATA.id,versionTag:env.CF_VERSION_METADATA.tag,createdAt:env.CF_VERSION_METADATA.timestamp}:null});const routed=await dispatchApiRoute(request,env,{historicalSimulation,historicalUniverseResearch,releaseReadiness,decisionOutcomesReadiness,decisionOutcomesEvaluation,runDecisionOutcomesBackfillNow,chat,history,dashboard,newsEndpoint,holdingAnalyses,createHoldingAnalysis,opportunityLosers,planLosersBasketEndpoint,loserBaselineQueueStatus,runLoserBaselineResearchNow,losersEvaluation,opportunityAnalysis,estimateTradeFees,exportBackup,restorePreview,restoreConfirm,previewImport,confirmImport,activity,cashMovements,createCashMovement,portfolioHistory,createPosition,tradePosition,updatePositionNav,deletePosition,updatePositionMetadata,positionChart},json);if(routed)return routed;if(u.pathname.startsWith("/api/"))return json({error:"not_found"},404);if(request.method==="GET"||request.method==="HEAD")return secureAsset(await env.ASSETS.fetch(request));return json({error:"method_not_allowed"},405)},scheduled(controller:ScheduledControllerLike,env:Env,ctx:ExecutionContextLike):void{dispatchScheduled(controller,env,ctx,{cleanupExpiredChatRateLimits,runLoserResearchBackfill,runDailyPortfolioSnapshot})}};
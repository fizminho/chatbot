import {dispatchApiRoute} from "./routes/api";
import {createPositionEndpoint as createPosition,tradePositionEndpoint as tradePosition,updatePositionNavEndpoint as updatePositionNav,deletePositionEndpoint as deletePosition,updatePositionMetadataEndpoint as updatePositionMetadata} from "./routes/portfolio";
import {opportunityLosersEndpoint as opportunityLosers,createRunLoserBaselineResearchHandler} from "./routes/opportunities";
import {planLosersBasketEndpoint} from "./routes/opportunities";
import {malaysiaDate} from "./time";
import {dispatchScheduled,type ScheduledControllerLike,type ExecutionContextLike} from "./scheduled";
import {opportunityAnalysisEndpoint as opportunityAnalysis} from "./routes/opportunities";
import {estimateTradeFeesEndpoint as estimateTradeFees,loserBaselineQueueStatusEndpoint as loserBaselineQueueStatus,losersEvaluationEndpoint as losersEvaluation} from "./routes/opportunities";
import {activityEndpoint as activity,cashMovementsEndpoint as cashMovements,createCashMovementEndpoint as createCashMovement,portfolioHistoryEndpoint as portfolioHistory,exportBackupEndpoint as exportBackup,restorePreviewEndpoint as restorePreview,restoreConfirmEndpoint as restoreConfirm,previewImportEndpoint as previewImport,confirmImportEndpoint as confirmImport} from "./routes/portfolio";
import {releaseReadinessEndpoint as releaseReadiness,runDecisionOutcomesBackfillNowEndpoint as runDecisionOutcomesBackfillNow,decisionOutcomesReadinessEndpoint as decisionOutcomesReadiness,decisionOutcomesEvaluationEndpoint as decisionOutcomesEvaluation} from "./routes/decision";
import {historyEndpoint as history,newsEndpoint,dashboardEndpoint as dashboard} from "./routes/assistant";
import {cleanupExpiredChatRateLimits} from "./rate-limit";
import {json,secureAsset} from "./http";
import {requireAccess,rateLimit} from "./middleware";
import {calculateHistoricalSimulation} from "./calc/historical-simulation";
import {calculateHistoricalTechnicalTimeline} from "./calc/historical-technical-replay";
import {calculateHistoricalSignalResearch} from "./calc/historical-signal-research";
import {aggregateHistoricalSignalResearch} from "./calc/historical-signal-universe";
import {runDecisionOutcomeBackfill} from "./calc/decision/journal";
import {executeCommand} from "./portfolio";
import type {ComputedReport} from "./calc/report";
import {formatDecisionV2AttentionSummary,formatDecisionV2Panel} from "./calc/decision/format";
import {getUsdMyrRate} from "./data/fx";
import {getYahooDailyData,yahooCandleDate} from "./data/yahoo";
import {calculateLiquidityMetrics,BURSA_LIQUIDITY_RULES,US_LIQUIDITY_RULES} from "./data/movers";
import {resolveBursaYahooSymbol} from "./data/yahoo-symbol";
import {calculateIndicators} from "./calc/indicators";
import {buildLosersAssessment} from "./calc/losers/assessment";
import {calculateLoserOutcomes} from "./calc/losers/outcomes";
import {planLosersBasket} from "./calc/losers/basket";
import {countWeekdaySessions,expectedCompletedSessionDate} from "./calc/losers/scheduled";
import {classifyDropCause} from "./calc/losers/drop-cause";
import {assessLoserTrendAndStabilisation} from "./calc/losers/stabilisation";
import {upsertLoserJournal,upsertLoserWatchlist,markLoserWatchlistTriggered,listActiveLoserWatchlist,getPreviousLoserRegimeInput,listPendingLoserOutcomes,listActiveLoserWatchlistWithSymbols,upsertLoserOutcomes,listPendingLoserBaselineQueue,markLoserBaselineQueue,normalizeLoserBaselineBatchSize} from "./calc/losers/journal";
import {loadLoserNews} from "./news/losers";
import {getBursaEquityTickToPriceRatioPct} from "./calc/ticks";
import {buildReportPositionScenarioContext} from "./calc/position-scenarios";
import {generateRoutedPortfolioAdvice} from "./ai/router";
import {PROMPT_VERSION} from "./ai/prompt";
import {loadPortfolioNews} from "./news/context";
import type {PortfolioNewsContext} from "./news/context";
import {classifyPortfolioNewsWithIlmu} from "./news/llm-classifier";
import {buildNewsAwarePortfolioDecision} from "./calc/news-assessment";
import {CommandInputError,parseCommand} from "./commands";
import {readChatContext,writeChatContext} from "./chat-cache";
import {isSameOriginRequest,parseChatPayload} from "./validation";
import type {D1Database,Env} from "./types";
async function loadDecisionNews(report:ComputedReport,env:Env):Promise<PortfolioNewsContext>{
 const keywordNews=await loadPortfolioNews(report,env.CACHE);
 return classifyPortfolioNewsWithIlmu(keywordNews,report,env,env.DB!,fetch);
}

export async function runDailyPortfolioSnapshot(env:Env,scheduledTime:number):Promise<void>{
 if(!env.DB)throw new Error("Daily portfolio snapshot skipped: D1 binding is unavailable.");
 const captured:{report:ComputedReport|null}={report:null};
 // The same deterministic report path records position monitoring and trailing state.
 await executeCommand(env.DB,{kind:"report"},env.CACHE,async computed=>{captured.report=computed;return "";},{newsLoader:report=>loadDecisionNews(report,env)});
 if(!captured.report)throw new Error("Daily portfolio value snapshot skipped: report unavailable.");
 const outcomes=await runDecisionOutcomeBackfill(env.DB,env.CACHE,scheduledTime);
 console.info("Decision Engine outcome backfill completed",outcomes);
 await persistPortfolioValueSnapshots(env.DB,captured.report,scheduledTime);
 console.info("Daily portfolio and position snapshots completed",{scheduledAt:new Date(scheduledTime).toISOString()});
}

export async function runLoserResearchBackfill(env:Env,scheduledTime:number,options:{baselineQueueOnly?:boolean;baselineQueueBatchSize?:number}={}):Promise<{
 status:"complete"|"skipped"|"error";asOfDate:string;yahooSymbolsUsed:number;tickerGroupsProcessed:number;
 watchlistReevaluated:number;watchlistTriggered:number;watchlistDeferred:number;
 outcomeRowsUpserted:number;outcomeTickersDeferred:number;newsChecked:number;
 baselineQueueProcessed:number;baselineQueueRejected:number;baselineQueueDeferred:number;
}>{
 const asOfDate=malaysiaDate(scheduledTime);
 const baselineQueueOnly=options.baselineQueueOnly===true;
 const baselineQueueBatchSize=normalizeLoserBaselineBatchSize(options.baselineQueueBatchSize);
 const summary={status:"complete" as const,asOfDate,yahooSymbolsUsed:0,tickerGroupsProcessed:0,watchlistReevaluated:0,watchlistTriggered:0,watchlistDeferred:0,outcomeRowsUpserted:0,outcomeTickersDeferred:0,newsChecked:0,baselineQueueProcessed:0,baselineQueueRejected:0,baselineQueueDeferred:0};
 if(!env.DB||env.LOSERS_PIPELINE_V2!=="on")return {...summary,status:"skipped"};
 try{
  const [watchlistRows,pendingRows,baselineQueueRows]=await Promise.all([
   baselineQueueOnly?Promise.resolve([]):listActiveLoserWatchlistWithSymbols(env.DB,asOfDate,200),
   baselineQueueOnly?Promise.resolve([]):listPendingLoserOutcomes(env.DB,asOfDate,500),
   listPendingLoserBaselineQueue(env.DB,baselineQueueOnly?baselineQueueBatchSize:5,new Date(scheduledTime)).catch(error=>{console.warn("Daily Losers baseline queue unavailable; existing research backfill will continue",error instanceof Error?error.message:"unknown error");return []; }),
  ]);
  type WatchRow=typeof watchlistRows[number];
  type OutcomeRow=typeof pendingRows[number];
  type Group={market:"US"|"MY";ticker:string;yahooSymbol:string;watchlistRows:WatchRow[];outcomeRows:OutcomeRow[]};
  const groups=new Map<string,Group>();
  const ensureGroup=(market:"US"|"MY",ticker:string,yahooSymbol:string):Group=>{
   const key=market+":"+ticker.toUpperCase();
   let group=groups.get(key);
   if(!group){group={market,ticker:ticker.toUpperCase(),yahooSymbol,watchlistRows:[],outcomeRows:[]};groups.set(key,group);}
   else if(yahooSymbol)group.yahooSymbol=yahooSymbol;
   return group;
  };
  let unresolvedWatchlist=0;
  for(const row of watchlistRows){
   const symbol=row.yahoo_symbol??(row.market==="US"?row.ticker:row.ticker.endsWith(".KL")?row.ticker:/^\d{4,6}$/.test(row.ticker)?row.ticker+".KL":null);
   if(!symbol){unresolvedWatchlist++;continue;}
   ensureGroup(row.market,row.ticker,symbol).watchlistRows.push(row);
  }
  for(const row of pendingRows)ensureGroup(row.market,row.ticker,row.yahoo_symbol).outcomeRows.push(row);
  const allGroups=[...groups.values()];
  const watchlistGroups=allGroups.filter(group=>group.watchlistRows.length>0).sort((a,b)=>a.watchlistRows[0].expires_date.localeCompare(b.watchlistRows[0].expires_date));
  const selected:Group[]=[];
  const selectedKeys=new Set<string>();
  for(const group of watchlistGroups.slice(0,6)){selected.push(group);selectedKeys.add(group.market+":"+group.ticker);}
  const outcomeGroups=allGroups.filter(group=>group.outcomeRows.length>0).sort((a,b)=>a.outcomeRows[0].as_of_date.localeCompare(b.outcomeRows[0].as_of_date));
  for(const group of outcomeGroups){
   const key=group.market+":"+group.ticker;
   if(selectedKeys.has(key)||selected.length>=(baselineQueueRows.length>0?8:10))continue;
   selected.push(group);selectedKeys.add(key);
  }
  summary.watchlistDeferred=Math.max(0,watchlistGroups.length-selected.filter(group=>group.watchlistRows.length>0).length)+unresolvedWatchlist;
  summary.outcomeTickersDeferred=Math.max(0,outcomeGroups.length-selected.filter(group=>group.outcomeRows.length>0).length);
  const markets=[...new Set([...selected.map(group=>group.market),...baselineQueueRows.slice(0,baselineQueueOnly?baselineQueueBatchSize:2).map(row=>row.market)])];
  const benchmarks=new Map<"US"|"MY",Awaited<ReturnType<typeof getYahooDailyData>>|null>();
  for(const market of markets){
   if(summary.yahooSymbolsUsed>=12)break;
   summary.yahooSymbolsUsed++;
   const symbol=market==="US"?"^GSPC":"^KLSE";
   try{benchmarks.set(market,await getYahooDailyData(symbol,env.CACHE));}
   catch{benchmarks.set(market,null);console.warn("Daily Losers benchmark unavailable",market,symbol);}
  }
  const queueJournalRows:Parameters<typeof upsertLoserJournal>[1]=[];
  const processedQueueIds:string[]=[];
  for(const queued of baselineQueueRows.slice(0,baselineQueueOnly?baselineQueueBatchSize:2)){
   const benchmark=benchmarks.get(queued.market)??null;
   if(!benchmark){await markLoserBaselineQueue(env.DB,queued.id,"defer","Benchmark history unavailable; retry after cooldown.");summary.baselineQueueDeferred++;continue;}
   let yahooSymbol=queued.yahoo_symbol;
   if(queued.market==="MY"&&!/^\d{4,6}\.KL$/.test(yahooSymbol)){
    const resolved=await resolveBursaYahooSymbol(queued.ticker,queued.name,env.CACHE).catch(()=>null);
    if(!resolved){await markLoserBaselineQueue(env.DB,queued.id,"rejected","Bursa Yahoo symbol could not be resolved.");summary.baselineQueueRejected++;continue;}
    yahooSymbol=resolved;
   }
   let hasDailyCache=false;
   if(env.CACHE){
    const cachedText=await env.CACHE.get("market:yahoo:daily:v5:"+yahooSymbol);
    if(cachedText){try{const parsed=JSON.parse(cachedText) as {symbol?:string;candles?:unknown};hasDailyCache=parsed.symbol===yahooSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed history */}}
   }
   if(!hasDailyCache&&summary.yahooSymbolsUsed>=12){await markLoserBaselineQueue(env.DB,queued.id,"defer","Yahoo history deferred by the request budget; retry after cooldown.");summary.baselineQueueDeferred++;continue;}
   summary.yahooSymbolsUsed++;
   let daily:Awaited<ReturnType<typeof getYahooDailyData>>;
   try{daily=await getYahooDailyData(yahooSymbol,env.CACHE);}
   catch(error){await markLoserBaselineQueue(env.DB,queued.id,"retry",error instanceof Error?error.message:"Yahoo history unavailable.");summary.baselineQueueDeferred++;continue;}
   const candles=daily.candles.filter(candle=>yahooCandleDate(candle.timestamp,daily.exchangeTimezone)<=queued.provider_session_date);
   const latest=candles[candles.length-1],latestDate=latest?yahooCandleDate(latest.timestamp,daily.exchangeTimezone):null;
   if(!latest||latestDate!==queued.provider_session_date){
    await markLoserBaselineQueue(env.DB,queued.id,"defer","Yahoo history does not contain the original provider session yet.");summary.baselineQueueDeferred++;continue;
   }
   const benchmarkCandles=benchmark.candles.filter(candle=>yahooCandleDate(candle.timestamp,benchmark.exchangeTimezone)<=queued.provider_session_date);
   const benchmarkDate=benchmarkCandles.length?yahooCandleDate(benchmarkCandles[benchmarkCandles.length-1].timestamp,benchmark.exchangeTimezone):null;
   if(benchmarkDate!==queued.provider_session_date){await markLoserBaselineQueue(env.DB,queued.id,"defer","Benchmark history is not aligned to the original provider session yet.");summary.baselineQueueDeferred++;continue;}
   const liquidity=calculateLiquidityMetrics(candles);
   const tickRatio=queued.market==="MY"?getBursaEquityTickToPriceRatioPct(queued.provider_price):null;
   const hardPass=queued.market==="US"
    ?queued.provider_price>=US_LIQUIDITY_RULES.minimumPrice&&candles.length>=US_LIQUIDITY_RULES.minimumCandles&&
     liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d>=US_LIQUIDITY_RULES.minimumActiveDays&&
     liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d>=US_LIQUIDITY_RULES.averageDailyTradedValue20d
    :liquidity.liquidityStatus==="liquid"&&queued.provider_traded_value!==null&&queued.provider_traded_value>=BURSA_LIQUIDITY_RULES.todayTradedValue&&
     tickRatio!==null&&tickRatio<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct&&
     queued.trading_status!=="suspended"&&queued.trading_status!=="halted"&&queued.trading_status!=="unknown";
   if(!hardPass){await markLoserBaselineQueue(env.DB,queued.id,"rejected","Original-session liquidity or trading-status filters did not pass.");summary.baselineQueueRejected++;continue;}
   const drop=classifyDropCause(candles,benchmarkCandles),trend=assessLoserTrendAndStabilisation(candles,drop.dropCause);
   queueJournalRows.push({market:queued.market,ticker:queued.ticker,yahooSymbol,asOfDate:queued.provider_session_date,
    losersVerdict:"watch_only",dropCause:drop.dropCause,retDay:drop.retDay,gapPct:drop.gapPct,relVolume:drop.relVolume,
    residualZ:drop.residualZ,stabilisationCount:trend.stabilisationCount,trendContext:trend.trendContext,
    close:latest.close,stop:null,tp1:null,atr:trend.atr14,
    features:{shortlisted:false,baselineOnly:true,hardFiltersPassed:true,source:"provider_ranked_decliner_queue",
     providerAsOf:queued.provider_as_of,providerPrice:queued.provider_price,providerTradedValue:queued.provider_traded_value,
     avgDailyTradedValue20d:liquidity.avgDailyTradedValue20d,tradingSessions20d:liquidity.tradingSessions20d,
     activeTradingDays20d:liquidity.activeTradingDays20d,dataFreshnessStatus:"pass",benchmarkAvailable:drop.benchmarkAvailable}});
   processedQueueIds.push(queued.id);
  }
  if(queueJournalRows.length)await upsertLoserJournal(env.DB,queueJournalRows);
  for(const id of processedQueueIds){await markLoserBaselineQueue(env.DB,id,"processed",null);summary.baselineQueueProcessed++;}
  const outcomeRecords:Parameters<typeof upsertLoserOutcomes>[1]=[];
  const researchJournalRows:Parameters<typeof upsertLoserJournal>[1]=[];
  const watchlistEvidence:Array<{
   key:string;group:Group;row:WatchRow;candles:Awaited<ReturnType<typeof getYahooDailyData>>["candles"];
   benchmarkCandles:Awaited<ReturnType<typeof getYahooDailyData>>["candles"]|null;
   exchangeName:string|null;fullExchangeName:string|null;liquidityPassed:boolean;
   drop:ReturnType<typeof classifyDropCause>;sessionsSinceDrop:number;previousRegimeInput:Awaited<ReturnType<typeof getPreviousLoserRegimeInput>>;
  }>=[];
  const newsCandidates:Array<{ticker:string;name:string;market:"US"|"MY";dropCause:ReturnType<typeof classifyDropCause>["dropCause"];residualZ:number|null}>=[];
  for(const group of selected){
   if(summary.yahooSymbolsUsed>=12)break;
   summary.yahooSymbolsUsed++;
   let daily:Awaited<ReturnType<typeof getYahooDailyData>>;
   try{daily=await getYahooDailyData(group.yahooSymbol,env.CACHE);}
   catch(error){console.warn("Daily Losers research history unavailable",group.ticker,error instanceof Error?error.message:"unknown error");continue;}
   summary.tickerGroupsProcessed++;
   const benchmark=benchmarks.get(group.market)??null;
   const benchmarkCandles=benchmark?.candles??null;
   for(const row of group.outcomeRows){
    const outcomes=calculateLoserOutcomes({
     asOfDate:row.as_of_date,decisionClose:row.close,stop:row.stop,stockCandles:daily.candles,
     benchmarkCandles:benchmarkCandles??[],resolvedAt:new Date(scheduledTime).toISOString(),
    });
    for(const outcome of outcomes)outcomeRecords.push({journalId:row.id,outcome});
   }
   const latest=daily.candles[daily.candles.length-1];
   if(!latest||!Number.isFinite(latest.close)||latest.close<=0)continue;
   const latestDate=yahooCandleDate(latest.timestamp,daily.exchangeTimezone);
   const freshnessPass=expectedCompletedSessionDate(group.market,asOfDate)!==null&&latestDate===expectedCompletedSessionDate(group.market,asOfDate);
   const liquidity=calculateLiquidityMetrics(daily.candles);
   const tickRatio=group.market==="MY"?getBursaEquityTickToPriceRatioPct(latest.close):null;
   const todayTradedValue=latest.close*(typeof latest.volume==="number"&&Number.isFinite(latest.volume)?latest.volume:0);
   const liquidityPassed=group.market==="US"
    ?daily.candles.length>=US_LIQUIDITY_RULES.minimumCandles&&latest.close>=US_LIQUIDITY_RULES.minimumPrice&&
     liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d>=US_LIQUIDITY_RULES.minimumActiveDays&&
     liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d>=US_LIQUIDITY_RULES.averageDailyTradedValue20d&&freshnessPass
    :liquidity.liquidityStatus==="liquid"&&freshnessPass&&todayTradedValue>=BURSA_LIQUIDITY_RULES.todayTradedValue&&
     tickRatio!==null&&tickRatio<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct&&todayTradedValue>0;
   const drop=classifyDropCause(daily.candles,benchmarkCandles);
   for(const row of group.watchlistRows){
    const previousRegimeInput=latestDate?await getPreviousLoserRegimeInput(env.DB,group.market,group.ticker,latestDate).catch(()=>null):null;
    const evidence={key:group.market+":"+group.ticker,group,row,candles:daily.candles,benchmarkCandles,
     exchangeName:daily.exchangeName??null,fullExchangeName:daily.fullExchangeName??null,liquidityPassed,drop,
     sessionsSinceDrop:countWeekdaySessions(row.added_date,asOfDate),previousRegimeInput};
    watchlistEvidence.push(evidence);
    if(liquidityPassed&&["gap_event","capitulation","drift_selloff"].includes(drop.dropCause)){
     newsCandidates.push({ticker:group.ticker,name:group.ticker,market:group.market,dropCause:drop.dropCause,residualZ:drop.residualZ});
    }
   }
  }
  for(let offset=0;offset<outcomeRecords.length;offset+=100){
   const chunk=outcomeRecords.slice(offset,offset+100);
   summary.outcomeRowsUpserted+=await upsertLoserOutcomes(env.DB,chunk);
  }
  let newsBatch:Awaited<ReturnType<typeof loadLoserNews>>|null=null;
  if(newsCandidates.length)try{newsBatch=await loadLoserNews(newsCandidates,env.CACHE);}catch{newsBatch=null;}
  const newsByKey=new Map<string,NonNullable<typeof newsBatch>["assessments"][number]>();
  for(const item of newsBatch?.assessments??[])newsByKey.set(item.market+":"+item.ticker,item);
  summary.newsChecked=newsBatch?.checked??0;
  for(const evidence of watchlistEvidence){
   const news=newsByKey.get(evidence.key);
   const materialNegativeNews=evidence.drop.dropCause==="market_wide"?false:news?.materialNegative??null;
   const assessment=buildLosersAssessment({
    market:evidence.group.market,candles:evidence.candles,benchmarkCandles:evidence.benchmarkCandles,
    exchangeName:evidence.exchangeName,fullExchangeName:evidence.fullExchangeName,liquidityPassed:evidence.liquidityPassed,
    materialNegativeNews,earningsEvent:news?.earningsRelated??false,unexplainedGap:news?.unexplainedGap??false,
    sessionsSinceDrop:evidence.sessionsSinceDrop,previousRegimeInput:evidence.previousRegimeInput,
   });
   const latest=evidence.candles[evidence.candles.length-1];
   const expectedSession=expectedCompletedSessionDate(evidence.group.market,asOfDate);
   if(latest&&latest.date===expectedSession&&Number.isFinite(latest.close)&&latest.close>0){
    researchJournalRows.push({
     market:evidence.group.market,ticker:evidence.group.ticker,yahooSymbol:evidence.group.yahooSymbol,asOfDate:latest.date!,
     losersVerdict:assessment.plan.losersVerdict,dropCause:evidence.drop.dropCause,retDay:evidence.drop.retDay,
     gapPct:evidence.drop.gapPct,relVolume:evidence.drop.relVolume,residualZ:evidence.drop.residualZ,
     stabilisationCount:assessment.trend.stabilisationCount,trendContext:assessment.trend.trendContext,
     close:latest.close,stop:assessment.plan.stopLoss,tp1:assessment.plan.target,atr:assessment.trend.atr14,
     features:{source:"scheduled_watchlist_reassessment",regime:assessment.regime,regimeCandidate:assessment.regimeCandidate,
      regimeEvidence:assessment.regimeEvidence,regimeConfirmed:assessment.regimeConfirmed,highVol:assessment.highVol,volatilitySizeFactor:assessment.plan.volatilitySizeFactor,
      liquidityPassed:evidence.liquidityPassed,materialNegativeNews,newsStatus:news?.status??"not_checked"},
    });
   }
   await upsertLoserWatchlist(env.DB,[{
    market:evidence.group.market,ticker:evidence.group.ticker,addedDate:evidence.row.added_date,
    triggerLevel:assessment.plan.trigger,triggerText:assessment.plan.triggerText,lastVerdict:assessment.plan.losersVerdict,
   }]);
   if(assessment.plan.losersVerdict==="candidate_stabilising"){
    await markLoserWatchlistTriggered(env.DB,evidence.group.market,evidence.group.ticker,new Date(scheduledTime).toISOString());
    summary.watchlistTriggered++;
   }
   summary.watchlistReevaluated++;
  }
  if(researchJournalRows.length)await upsertLoserJournal(env.DB,researchJournalRows);
  console.info("Daily Losers watchlist and outcome backfill completed",{...summary,journalRowsUpserted:researchJournalRows.length});
  return summary;
 }catch(error){
  console.error("Daily Losers watchlist/outcome backfill failed",error instanceof Error?error.message:"unknown error");
  return {...summary,status:"error"};
 }
}


async function persistPortfolioValueSnapshots(db:D1Database,report:ComputedReport,scheduledTime:number):Promise<void>{
 const snapshotDate=malaysiaDate(scheduledTime),recordedAt=new Date(scheduledTime).toISOString();
 const positions=report.positions;
 for(const currency of report.currencies){
  const members=positions.filter(position=>position.portfolio.currency===currency.currency&&position.portfolio.quantity>0);
  const priced=members.filter(position=>position.portfolio.marketValue!==null);
  const unpriced=members.length-priced.length;
  const completeness=currency.totalValue===null?"incomplete":members.some(position=>position.source==="manual")?"manual_data":"complete";
  const previous=await db.prepare("SELECT recorded_at FROM portfolio_value_history WHERE currency=? AND snapshot_date<? ORDER BY snapshot_date DESC LIMIT 1").bind(currency.currency,snapshotDate).first<{recorded_at:string}>();
  const previousTime=previous?.recorded_at??null;
  const flow=await db.prepare("SELECT COALESCE(SUM(amount),0) AS amount FROM cash_movements WHERE currency=? AND movement_type IN ('opening_balance','deposit','withdrawal','adjustment') AND ts>? AND ts<=?").bind(currency.currency,previousTime??"0000-01-01T00:00:00.000Z",recordedAt).first<{amount:number}>();
  const investedValue=priced.reduce((sum,position)=>sum+(position.portfolio.marketValue??0),0);
  await db.prepare("INSERT INTO portfolio_value_history(currency,snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(currency,snapshot_date) DO UPDATE SET recorded_at=excluded.recorded_at,total_value=excluded.total_value,invested_value=excluded.invested_value,cash_balance=excluded.cash_balance,net_external_flow=excluded.net_external_flow,position_count=excluded.position_count,priced_positions=excluded.priced_positions,unpriced_positions=excluded.unpriced_positions,completeness=excluded.completeness")
   .bind(currency.currency,snapshotDate,recordedAt,currency.totalValue,investedValue,currency.cash,flow?.amount??0,members.length,priced.length,unpriced,completeness).run();
 }
}
async function chat(request:Request,env:Env):Promise<Response>{if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);const user=await requireAccess(request,env);if(user instanceof Response)return user;if(!env.DB)return json({error:"database_not_configured"},503);const limited=await rateLimit(env,user.subject);if(limited)return limited;let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}const payload=parseChatPayload(body);if(!payload)return json({error:"invalid_request",message:"Message must contain 1 to 4000 characters and session_id must be a UUID."},400);const sessionId=payload.session_id??crypto.randomUUID(),ts=new Date().toISOString();const conversationHistory=await readChatContext(env.CACHE,user.subject,sessionId);let reply:string;let replySource="commands";try{if(payload.message.startsWith("/")){const command=parseCommand(payload.message);reply=await executeCommand(env.DB,command,env.CACHE,undefined,command.kind==="report"?{newsLoader:report=>loadDecisionNews(report,env)}:{});}else if(!env.GEMINI_API_KEY&&!env.ILMU_API_KEY){replySource="configuration";reply="AI commentary is not configured yet. Add ILMU_API_KEY or GEMINI_API_KEY as a Cloudflare Worker secret to enable portfolio questions. You can still use /report and the other commands.";}else {replySource="gemini";let loadedNewsContext:PortfolioNewsContext|null=null;reply=await executeCommand(env.DB,{kind:"report"},env.CACHE,async(report,fallback)=>{const newsContext=loadedNewsContext??await loadDecisionNews(report,env);const fxRate=await getUsdMyrRate(env.CACHE).catch(()=>null);const newsDecision=buildNewsAwarePortfolioDecision(report,newsContext,fxRate?{rate:fxRate.rate,asOf:fxRate.asOf}:null);
const overlayByTicker=new Map(newsDecision.positions.map(position=>[position.ticker,position.decision]));
const overlayUpdates=report.positions.filter(position=>position.asOf&&overlayByTicker.has(position.portfolio.ticker)).map(position=>env.DB!.prepare("UPDATE decision_journal SET news_decision=? WHERE ticker=? AND as_of_date=? AND policy_version='decision_v1'").bind(overlayByTicker.get(position.portfolio.ticker)??null,position.portfolio.ticker,position.asOf));
if(overlayUpdates.length)await env.DB!.batch(overlayUpdates);
const positionScenarios=buildReportPositionScenarioContext(report,fxRate?.rate??null);const result=await generateRoutedPortfolioAdvice(payload.message,report,env,env.DB!,fetch,{newsContext,newsDecision,positionScenarios,conversationHistory:conversationHistory.map(item=>({role:item.role,content:item.content}))});if(result.ok&&result.text){replySource=result.provider??"gemini";const attentionSummary=formatDecisionV2AttentionSummary(report),decisionPanel=formatDecisionV2Panel(report);return [attentionSummary,result.text,decisionPanel].filter(Boolean).join("\n\n");}replySource="report_fallback";const retry=result.retryAfterMs?" Provider retry window: about "+Math.ceil(result.retryAfterMs/60000)+" minute(s).":"";const decisionLines=newsDecision.positions.map(position=>"\n"+position.ticker+": "+position.decision.toUpperCase()+" | "+position.newsImpact+" | "+position.technicalStatus+" | LEVELS "+position.levelConfidence.toUpperCase()+" ("+position.levelBasis.barsAvailable+" bars) | WEIGHT "+(position.concentration.weightPct===null?"N/A":position.concentration.weightPct.toFixed(1)+"% "+position.concentration.basis)+" | SL "+(position.sl??"N/A")+" | TP1 "+(position.tp1??"N/A")+" | TP2 "+(position.tp2??"N/A")+"\n"+position.reasons.map(reason=>"- "+reason).join("\n")).join("\n");const fmt=(value:number|null|undefined,decimals=2)=>value===null||value===undefined||!Number.isFinite(value)?"N/A":Number(value.toFixed(decimals)).toString();const scenarioLines=positionScenarios.map(position=>"\n"+position.ticker+" ("+position.currency+") scenarios; weight basis: "+position.weightBasis.replace(/_/g," ")+". "+(position.limitation??"")+(position.scenarios.length?"\n"+position.scenarios.map(scenario=>scenario.action+": qty "+fmt(scenario.quantity,4)+", avg cost "+fmt(scenario.averageCost,4)+", value "+fmt(scenario.positionValue)+", sleeve weight "+fmt(scenario.positionWeightPct)+"%, cash after gross proceeds "+fmt(scenario.cashAfter)+", estimated sell fees "+fmt(scenario.estimatedSellFees?.totalKnownFees??null)+" "+(scenario.estimatedSellFees?.currency??"")+" ("+(scenario.estimatedSellFees?.completeness??"not applicable")+"), net trim proceeds "+fmt(scenario.netTrimProceeds)+" "+(scenario.estimatedSellFees?.currency??"")+", cash after net fees "+fmt(scenario.cashAfterNetOfFees)+", gross loss at stop "+fmt(scenario.grossLossAtStop)+", gain at stop "+fmt(scenario.gainAtStop)+", net P/L at stop "+fmt(scenario.netPnlAtStop)+", price-to-stop exposure "+fmt(scenario.priceToStopExposure)+". "+scenario.note).join("\n"):"") ).join("\n");const newsLines=newsContext.positions.map(position=>"\n"+position.ticker+": "+(position.newsStatus==="unavailable"?"News retrieval unavailable: "+(position.retrievalError??"provider error")+".":position.newsStatus==="no_recent_articles"?"No recent headlines found (not evidence of no material news).":position.articles.slice(0,3).map(article=>"- "+article.title+" ("+(article.publishedAt??"undated")+", "+article.publisher+") "+article.url).join("\n"))).join("\n");return fallback+"\n\nDeterministic news-aware assessment:"+decisionLines+"\n\nRead-only position scenario comparison (no trade instruction):"+scenarioLines+"\nBUY_MORE is not assessed without a user-supplied purchase size; REDUCE_25 is illustrative; show gross proceeds separately from estimated net proceeds after Moomoo MY fees. If a fee estimate is partial, do not claim net proceeds or net cash-after values.\n\nNews headlines (unverified discovery; open sources before acting):"+newsLines+"\n\nAI commentary is unavailable ("+(result.reason??"unknown error")+", "+(result.attemptedModels?.length??0)+" model(s) attempted, HTTP "+(result.providerStatus??"unknown")+(result.providerMessage?": "+result.providerMessage:"")+".)"+retry+" The deterministic report is shown instead.";},{newsLoader:async report=>{loadedNewsContext=await loadDecisionNews(report,env);return loadedNewsContext;}})} }catch(error){reply=error instanceof CommandInputError?error.message:"The command could not be completed. Check the input and try again."}try{await writeChatContext(env.CACHE,user.subject,sessionId,[...conversationHistory,{role:"user",content:payload.message,ts},{role:"assistant",content:reply,ts:new Date().toISOString()}])}catch(error){console.warn("Ephemeral chat context cache write failed",{reason:error instanceof Error?error.message:"unknown"})}return json({reply,session_id:sessionId,meta:{source:replySource,as_of:ts}})}










interface StoredHoldingAnalysis {
 id:string;ticker:string;created_at:string;provider:string;model:string;prompt_version:string|null;report_generated_at:string;
 news_retrieved_at:string;news_snapshot_json:string;decision_json:string|null;analysis_text:string;
}
function parseStoredJson<T>(value:string|null|undefined,fallback:T):T{
 if(!value)return fallback;
 try{return JSON.parse(value) as T}catch{return fallback}
}
async function holdingAnalyses(request:Request,env:Env,ticker:string):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string}>();
  if(!holding)return json({error:"position_not_found"},404);
  const rows=await env.DB.prepare("SELECT id,ticker,created_at,provider,model,prompt_version,report_generated_at,news_retrieved_at,news_snapshot_json,decision_json,analysis_text FROM holding_ai_analyses WHERE ticker=? ORDER BY created_at DESC LIMIT 12").bind(normalized).all<StoredHoldingAnalysis>();
  const analyses=(rows.results??[]).map(row=>({
   id:row.id,ticker:row.ticker,createdAt:row.created_at,provider:row.provider,model:row.model,promptVersion:row.prompt_version??null,
   reportGeneratedAt:row.report_generated_at,newsRetrievedAt:row.news_retrieved_at,
   newsSnapshot:parseStoredJson(row.news_snapshot_json,null),
   decision:parseStoredJson(row.decision_json,null),text:row.analysis_text,
  }));
  return json({ticker:normalized,analyses});
 }catch(error){
  console.error("Saved holding analyses could not be loaded",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"holding_analysis_history_unavailable"},503);
 }
}
async function createHoldingAnalysis(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 if(!env.GEMINI_API_KEY&&!env.ILMU_API_KEY)return json({error:"ai_not_configured",message:"AI analysis is not configured. Existing portfolio and news views remain available."},503);
 const limited=await rateLimit(env,user.subject);if(limited)return limited;
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker,name,asset_type,qty FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string;name:string;asset_type:string;qty:number}>();
  if(!holding)return json({error:"position_not_found"},404);
  if(holding.asset_type==="mmf")return json({error:"analysis_not_applicable",message:"AI technical holding analysis is available for equity and ETF positions, not manual NAV funds."},422);
  if(!(Number(holding.qty)>0))return json({error:"empty_position",message:"Add a holding quantity before generating its AI analysis."},422);
  const reportResult:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{reportResult.report=report;return "";});
  if(!reportResult.report)return json({error:"position_report_unavailable"},502);
  const report=reportResult.report;
  const position=report.positions.find(item=>item.portfolio.ticker.toUpperCase()===normalized);
  if(!position)return json({error:"position_report_unavailable"},502);
  const scopedReport={...report,positions:[position]} as ComputedReport;
  const keywordNewsContext=await loadPortfolioNews(scopedReport,env.CACHE,fetch,new Date(),true);const newsContext=await classifyPortfolioNewsWithIlmu(keywordNewsContext,scopedReport,env,env.DB!,fetch);
  const fxRate=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const newsDecision=buildNewsAwarePortfolioDecision(scopedReport,newsContext,fxRate?{rate:fxRate.rate,asOf:fxRate.asOf}:null);
  const positionScenarios=buildReportPositionScenarioContext(scopedReport);
  const question="Create a standalone saved AI review for "+normalized+" only. Use these sections in this order: Executive view; AI-compiled news brief; News evidence and uncertainty; Technical and TP/SL comparison; Position risk and management; What to monitor next. Summarise related headlines by event and date, separate company-specific news from sector or macro context, remove duplicate stories, explain potential relevance without inventing financial impact, and include publisher, publication date and source URL for every material item. Explicitly state when news coverage is partial, unavailable, stale or empty. Compare the news with this holding's current price, average cost, technical indicators, market freshness, SL, TP1, TP2 and trailing stop. The deterministic decision overlay is authoritative. This is an explanation, not an order or a new buy/sell instruction. Do not change any calculated level, quantity or portfolio value. Keep the review focused on this one holding.";
  const generated=await generateRoutedPortfolioAdvice(question,scopedReport,env,env.DB,fetch,{
   newsContext,newsDecision,positionScenarios,
  });
  if(!generated.ok||!generated.text){
   const retry=generated.retryAfterMs?Math.ceil(generated.retryAfterMs/60000):null;
   return json({error:"ai_analysis_unavailable",reason:generated.reason??"unknown",retryAfterMinutes:retry,message:generated.reason==="quota_exhausted"?"The free AI quota is currently unavailable. Your saved analyses and source headlines are unchanged.":"AI analysis could not be generated right now. Your saved results are unchanged."},503);
  }
  const id=crypto.randomUUID(),createdAt=new Date().toISOString(),provider=generated.provider??"gemini",model=generated.model??(provider==="ilmu"?"ilmu-v3.1":env.GEMINI_MODEL??"gemini-3.8-flash");
  const snapshot={provider:newsContext.provider,retrievedAt:newsContext.retrievedAt,coverage:newsContext.coverage,positions:newsContext.positions,limitations:newsContext.limitations};
  const decision=newsDecision.positions.find(item=>item.ticker===normalized)??null;
  await env.DB.prepare("INSERT INTO holding_ai_analyses(id,ticker,created_at,provider,model,prompt_version,report_generated_at,news_retrieved_at,news_snapshot_json,decision_json,analysis_text,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
   .bind(id,normalized,createdAt,provider,model,PROMPT_VERSION,report.generatedAt,newsContext.retrievedAt,JSON.stringify(snapshot),JSON.stringify(decision),generated.text,user.subject).run();
  return json({analysis:{id,ticker:normalized,createdAt,provider,model,promptVersion:PROMPT_VERSION,reportGeneratedAt:report.generatedAt,newsRetrievedAt:newsContext.retrievedAt,newsSnapshot:snapshot,decision,text:generated.text}},201);
 }catch(error){
  console.error("Holding AI analysis failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"holding_analysis_failed",message:"The holding analysis could not be completed or saved. Existing saved results are unchanged."},502);
 }
}

async function positionChart(request:Request,env:Env,ticker:string):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,vol_class FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;vol_class:"low"|"normal"|"high"}>();
  if(!holding)return json({error:"position_not_found"},404);
  if(holding.asset_type==="mmf")return json({error:"chart_not_applicable",message:"Money-market funds use NAV history and do not have an equity price chart."},422);
  let yahooSymbol=holding.yahoo_symbol??"";
  if(holding.currency==="MYR"&&(!yahooSymbol||yahooSymbol===normalized||yahooSymbol===normalized+".KL")){
   const resolved=await resolveBursaYahooSymbol(normalized,holding.name,env.CACHE);
   if(!resolved)return json({error:"market_symbol_unavailable",message:"Yahoo Finance could not confidently match this Bursa holding. No chart data was loaded."},422);
   yahooSymbol=resolved;
   await env.DB.prepare("UPDATE holdings SET yahoo_symbol=?,updated_at=? WHERE ticker=?").bind(resolved,new Date().toISOString(),normalized).run();
  }
  if(!yahooSymbol)return json({error:"market_symbol_unavailable"},422);
  const reportResult:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{reportResult.report=report;return "";});
  const position=reportResult.report?.positions.find(item=>item.portfolio.ticker===normalized);
  if(!position)return json({error:"position_report_unavailable"},502);
  const market=await getYahooDailyData(yahooSymbol,env.CACHE);
  const candles=market.candles.map(candle=>({
   date:yahooCandleDate(candle.timestamp,market.exchangeTimezone),
   timestamp:candle.timestamp,
   high:candle.high,
   low:candle.low,
   close:candle.close,
  }));
  const latest=market.candles[market.candles.length-1];
  const indicators=calculateIndicators(market.candles);
  // Reuse the dashboard's adaptive bracket and management result. Recalculating
  // here with only standard indicators would silently hide IPO provisional levels.
  const calculated=position.bracket;
  const trailingState=await env.DB.prepare("SELECT trailing_stop FROM position_trailing_state WHERE ticker=?").bind(normalized).first<{trailing_stop:number|null}>();
  const ipoDiscoveryWithoutBracket=calculated.analysisMode==="ipo_early_stage"&&calculated.barsAvailable<5;
  const effectiveStop=ipoDiscoveryWithoutBracket?null:calculated.stopLoss===null?trailingState?.trailing_stop??null:
   trailingState?.trailing_stop===null||trailingState?.trailing_stop===undefined?calculated.stopLoss:
   Math.max(calculated.stopLoss,trailingState.trailing_stop);
  const history=await env.DB.prepare("SELECT as_of_date,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,evidence_score,evidence_confidence,evidence_json FROM position_monitoring_history WHERE ticker=? ORDER BY as_of_date DESC LIMIT 60").bind(normalized).all<{as_of_date:string;close_price:number|null;status:string;stop_loss:number|null;take_profit1:number|null;take_profit2:number|null;gain_lock_floor:number|null;evidence_score:number|null;evidence_confidence:"high"|"moderate"|"low"|null;evidence_json:string|null}>();
  return json({
   ticker:holding.ticker,
   name:holding.name,
   yahooSymbol,
   volatilityClass:holding.vol_class,
   assetType:holding.asset_type,
   currency:holding.currency,
   source:market.source,
   asOf:candles[candles.length-1]?.date??null,
   exchangeTimezone:market.exchangeTimezone,
   candles,
   levels:{
    averageCost:holding.avg_cost,
    latestClose:latest?.close??null,
    stopLoss:effectiveStop,
    technicalStop:calculated.stopLoss,
    takeProfit1:calculated.takeProfit1,
    takeProfit2:calculated.takeProfit2,
    trailingStop:ipoDiscoveryWithoutBracket?null:trailingState?.trailing_stop??null,
    gainLockFloor:calculated.profitLockLevel,
    support:calculated.support,
    resistance:calculated.resistance,
    targetMethod:calculated.targetMethod,
    takeProfit1Method:calculated.takeProfit1Method,
    takeProfit1Reference:calculated.takeProfit1Reference,
    takeProfit2Method:calculated.takeProfit2Method,
    takeProfit2Reference:calculated.takeProfit2Reference,
    analysisMode:calculated.analysisMode,
    maturityStage:calculated.maturityStage,
    confidence:calculated.confidence,
    barsAvailable:calculated.barsAvailable,
    atrPeriod:calculated.atrPeriod,
    swingPeriod:calculated.swingPeriod,
    anchoredVwap:calculated.anchoredVwap,
    listingDayHigh:calculated.listingDayHigh,
    listingDayLow:calculated.listingDayLow,
   },
   indicators:position.indicators??indicators,
   evidence:position.evidence,
   management:position.management,
   exitPlan:position.exitPlan??null,
   trailing:position.trailing??null,
   history:(history.results??[]).reverse(),
   generatedAt:reportResult.report?.generatedAt??new Date().toISOString(),
  });
 }catch(error){
  console.error("Position chart request failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"position_chart_unavailable",message:"Price history or position analysis could not be loaded."},502);
 }
}


interface OpportunityRequest {ticker:string;yahooSymbol:string;assetType:"equity"|"etf";currency:"USD"|"MYR";volatilityClass:"low"|"normal"|"high";quantity:number|null;spend:number|null;fee:number}

























async function historicalSimulation(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.CACHE)return json({error:"market_cache_unavailable"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||JSON.stringify(body).length>4000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const market=p.market,ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 const entryDate=typeof p.entryDate==="string"?p.entryDate:"",exitDate=typeof p.exitDate==="string"?p.exitDate:"";
 const quantity=p.quantity===undefined||p.quantity===""?1:Number(p.quantity);
 const yahooSymbolInput=typeof p.yahooSymbol==="string"?p.yahooSymbol.trim().toUpperCase():"";
 const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if((market!=="US"&&market!=="MY")||! /^[A-Z0-9.^_-]{1,24}$/.test(ticker)||
    (yahooSymbolInput&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooSymbolInput))||
    !validDate(entryDate)||!validDate(exitDate)||exitDate<=entryDate||
    !Number.isFinite(quantity)||quantity<=0||quantity>100000000){
  return json({error:"invalid_simulation_request",message:"Enter a valid ticker, market, entry date, later exit date and positive quantity."},400);
 }
 let yahooSymbol=yahooSymbolInput|| (market==="MY"?(/^\d{4,6}$/.test(ticker)?ticker+".KL":ticker.endsWith(".KL")?ticker:ticker+".KL"):ticker);
 try{
  const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
  const expectedCurrency=market==="MY"?"MYR":"USD";
  if(daily.currency&&daily.currency!==expectedCurrency)return json({error:"market_currency_mismatch",message:"Yahoo Finance reports "+daily.currency+" for this symbol; selected market expects "+expectedCurrency+"."},422);
  const candles=daily.candles.map(candle=>({date:yahooCandleDate(candle.timestamp,daily.exchangeTimezone),open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume}));
  const result=calculateHistoricalSimulation({ticker,market,currency:expectedCurrency,entryDate,exitDate,quantity,candles});
  if(!result)return json({error:"historical_prices_unavailable",message:"Exact completed daily candles were not found for both dates. Choose dates with a trading session inside the available Yahoo history.",availableFrom:candles[0]?.date??null,availableTo:candles[candles.length-1]?.date??null},422);
  let technicalTimeline:ReturnType<typeof calculateHistoricalTechnicalTimeline>;try{technicalTimeline=calculateHistoricalTechnicalTimeline(candles,entryDate,exitDate);}catch(error){return json({error:"historical_technical_replay_unavailable",message:error instanceof Error?error.message:"Historical technical replay is unavailable."},422);}
  const researchReplay=calculateHistoricalSignalResearch(candles,entryDate,exitDate);
  return json({...result,technicalTimeline,researchReplay,yahooSymbol,exchangeName:daily.fullExchangeName??daily.exchangeName??null,source:daily.source,historyRange:{from:candles[0]?.date??null,to:candles[candles.length-1]?.date??null},limitations:["Price-only simulation using daily Yahoo OHLC data.","Excludes broker fees, taxes, dividends and cash interest.","Technical score is partial and not a probability; missing inputs reduce coverage.","Does not reconstruct historical fundamentals, news, events, portfolio exposure or the full Sembang decision verdict.","Results remain in the instrument currency; no historical MYR/USD conversion is applied."]});
 }catch(error){
  console.warn("Historical simulation failed",error instanceof Error?error.message:"unknown error");
  return json({error:"historical_simulation_unavailable",message:"Yahoo historical prices could not be loaded for this ticker."},502);
 }
}

async function historicalUniverseResearch(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.CACHE)return json({error:"market_cache_unavailable"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||JSON.stringify(body).length>4000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>,market=p.market;
 const fromDate=typeof p.fromDate==="string"?p.fromDate:"",toDate=typeof p.toDate==="string"?p.toDate:"";
 const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if((market!=="US"&&market!=="MY")||!validDate(fromDate)||!validDate(toDate)||toDate<fromDate||!Array.isArray(p.tickers))
  return json({error:"invalid_research_request",message:"Choose a market, valid date range and a list of ticker symbols."},400);
 const rawTickers=p.tickers;
 if(rawTickers.length<1||rawTickers.length>8||rawTickers.some(value=>typeof value!=="string"))
  return json({error:"invalid_ticker_count",message:"Enter between 1 and 8 ticker symbols per research run."},400);
 const tickers=[...new Set((rawTickers as string[]).map(value=>value.trim().toUpperCase()).filter(Boolean))];
 if(!tickers.length||tickers.some(ticker=>!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)))
  return json({error:"invalid_tickers",message:"Use comma, space or newline separated ticker symbols without unsupported characters."},400);
 const expectedCurrency=market==="MY"?"MYR":"USD";
 const successful:Array<{ticker:string;yahooSymbol:string;source:"yahoo"|"cache";historyFrom:string|null;historyTo:string|null;research:ReturnType<typeof calculateHistoricalSignalResearch>}>= [];
 const failed:Array<{ticker:string;yahooSymbol:string;error:string}>=[];
 for(let offset=0;offset<tickers.length;offset+=4){
  const batch=tickers.slice(offset,offset+4);
  const loaded:Array<
   {ticker:string;yahooSymbol:string;source:"yahoo"|"cache";historyFrom:string|null;historyTo:string|null;research:ReturnType<typeof calculateHistoricalSignalResearch>} |
   {ticker:string;yahooSymbol:string;error:string}
  >=await Promise.all(batch.map(async ticker=>{
   const yahooSymbol=market==="MY"?(ticker.endsWith(".KL")?ticker:/^\d{4,6}$/.test(ticker)?ticker+".KL":ticker+".KL"):ticker;
   try{
    const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
    if(daily.currency&&daily.currency!==expectedCurrency)throw new Error("Currency mismatch");
    const candles=daily.candles.map(candle=>({date:yahooCandleDate(candle.timestamp,daily.exchangeTimezone),open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume}));
    const research=calculateHistoricalSignalResearch(candles,fromDate,toDate,5);
    return {ticker,yahooSymbol,source:daily.source,historyFrom:candles[0]?.date??null,historyTo:candles[candles.length-1]?.date??null,research};
   }catch(error){
    return {ticker,yahooSymbol,error:error instanceof Error&&error.message==="Currency mismatch"?"Yahoo Finance currency does not match the selected market.":"Historical Yahoo data or replay is unavailable."};
   }
  }));
  for(const item of loaded){
   if("research" in item)successful.push(item);
   else failed.push(item);
  }
 }
 const result=aggregateHistoricalSignalResearch({fromDate,toDate,tickers:successful,failed});
 return json({...result,samplingIntervalSessions:5,maxTickersPerRun:8});
}

const runLoserBaselineResearchNow=createRunLoserBaselineResearchHandler(runLoserResearchBackfill);
export default{async fetch(request:Request,env:Env):Promise<Response>{const u=new URL(request.url);if(request.method==="GET"&&u.pathname==="/health")return json({status:"ok",version:env.APP_VERSION??"unversioned",deployment:env.CF_VERSION_METADATA?{versionId:env.CF_VERSION_METADATA.id,versionTag:env.CF_VERSION_METADATA.tag,createdAt:env.CF_VERSION_METADATA.timestamp}:null});const routed=await dispatchApiRoute(request,env,{historicalSimulation,historicalUniverseResearch,releaseReadiness,decisionOutcomesReadiness,decisionOutcomesEvaluation,runDecisionOutcomesBackfillNow,chat,history,dashboard,newsEndpoint,holdingAnalyses,createHoldingAnalysis,opportunityLosers,planLosersBasketEndpoint,loserBaselineQueueStatus,runLoserBaselineResearchNow,losersEvaluation,opportunityAnalysis,estimateTradeFees,exportBackup,restorePreview,restoreConfirm,previewImport,confirmImport,activity,cashMovements,createCashMovement,portfolioHistory,createPosition,tradePosition,updatePositionNav,deletePosition,updatePositionMetadata,positionChart},json);if(routed)return routed;if(u.pathname.startsWith("/api/"))return json({error:"not_found"},404);if(request.method==="GET"||request.method==="HEAD")return secureAsset(await env.ASSETS.fetch(request));return json({error:"method_not_allowed"},405)},scheduled(controller:ScheduledControllerLike,env:Env,ctx:ExecutionContextLike):void{dispatchScheduled(controller,env,ctx,{cleanupExpiredChatRateLimits,runLoserResearchBackfill,runDailyPortfolioSnapshot})}};
import {authenticateAccess,isAccessConfigured} from "./auth";
import {consumeChatRateLimit,cleanupExpiredChatRateLimits} from "./rate-limit";
import {calculateHistoricalSimulation} from "./calc/historical-simulation";
import {calculateHistoricalTechnicalTimeline} from "./calc/historical-technical-replay";
import {calculateHistoricalSignalResearch} from "./calc/historical-signal-research";
import {aggregateHistoricalSignalResearch} from "./calc/historical-signal-universe";
import {runDecisionOutcomeBackfill,getDecisionOutcomeReadiness,getDecisionOutcomeEvaluation} from "./calc/decision/journal";
import {executeCommand} from "./portfolio";
import type {ComputedReport} from "./calc/report";
import {formatDecisionV2AttentionSummary,formatDecisionV2Panel} from "./calc/decision/format";
import {enrichPortfolioValueHistory} from "./calc/portfolio-history";
import {calculateTimeWeightedReturnV2,calculateXirrFromSnapshotsV2} from "./calc/accounting-v2";
import {getUsdMyrRate} from "./data/fx";
import {calculateCombinedMyrDisplay,calculateCombinedBuyingPower} from "./calc/fx";
import {getYahooDailyData,yahooCandleDate} from "./data/yahoo";
import {getDailyLosers,calculateLiquidityMetrics,BURSA_LIQUIDITY_RULES,US_LIQUIDITY_RULES} from "./data/movers";
import {resolveBursaYahooSymbol} from "./data/yahoo-symbol";
import {selectTradedValueShortlist} from "./ai/shortlist";
import {calculateIndicators} from "./calc/indicators";
import {buildLosersAssessment} from "./calc/losers/assessment";
import {calculateLoserOutcomes} from "./calc/losers/outcomes";
import {planLosersBasket} from "./calc/losers/basket";
import {buildLoserEvaluation} from "./calc/losers/evaluation";
import {countWeekdaySessions,expectedCompletedSessionDate} from "./calc/losers/scheduled";
import {classifyDropCause} from "./calc/losers/drop-cause";
import {assessLoserTrendAndStabilisation} from "./calc/losers/stabilisation";
import {upsertLoserJournal,upsertLoserWatchlist,markLoserWatchlistTriggered,listActiveLoserWatchlist,getPreviousLoserRegimeInput,listPendingLoserOutcomes,listActiveLoserWatchlistWithSymbols,upsertLoserOutcomes,enqueueLoserBaselineCandidates,listPendingLoserBaselineQueue,markLoserBaselineQueue,normalizeLoserBaselineBatchSize} from "./calc/losers/journal";
import {summariseLoserBaselineRejections} from "./calc/losers/queue-diagnostics";
import {loadLoserNews} from "./news/losers";
import {getBursaEquityTickToPriceRatioPct} from "./calc/ticks";
import {evaluateDataFreshness} from "./calc/data-freshness";
import {classifyVolatility} from "./calc/volatility";
import {calculateBracket} from "./calc/brackets";
import {advisePosition} from "./calc/management";
import {analyseOpportunity} from "./calc/opportunity";
import {comparePositionScenarios,buildReportPositionScenarioContext} from "./calc/position-scenarios";
import {assessMarketFreshness} from "./calc/freshness";
import {generateRoutedPortfolioAdvice} from "./ai/router";
import {PROMPT_VERSION} from "./ai/prompt";
import {loadPortfolioNews} from "./news/context";
import type {PortfolioNewsContext} from "./news/context";
import {classifyPortfolioNewsWithIlmu} from "./news/llm-classifier";
import {buildNewsAwarePortfolioDecision} from "./calc/news-assessment";
import {adviseAccumulation} from "./calc/accumulation";
import {estimateMoomooMyBuyFees,estimateMoomooMySellFees} from "./calc/fees";
import {calculateExitPlan, calculateAutomaticExitPolicy} from "./calc/exit-plan";
import {CommandInputError,parseCommand} from "./commands";
import {readChatContext,writeChatContext} from "./chat-cache";
import {isSameOriginRequest,isValidSessionId,parseChatPayload} from "./validation";
import type {D1Database,D1PreparedStatement,Env} from "./types";
const RATE_LIMIT_PER_HOUR=30;
interface ScheduledControllerLike { scheduledTime:number; cron:string }
interface ExecutionContextLike { waitUntil(promise:Promise<unknown>):void }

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

function malaysiaDate(timestamp:number):string{
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(timestamp));
 const values=new Map(parts.map(part=>[part.type,part.value]));
 return values.get("year")+"-"+values.get("month")+"-"+values.get("day");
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
function json(data:unknown,status=200):Response{return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})}
function secureAsset(response:Response):Response{const h=new Headers(response.headers);h.set("X-Content-Type-Options","nosniff");h.set("Referrer-Policy","strict-origin-when-cross-origin");h.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");h.set("X-Frame-Options","DENY");if(h.get("Content-Type")?.includes("text/html"))h.set("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h})}
async function requireAccess(request:Request,env:Env):Promise<{subject:string}|Response>{if(!isAccessConfigured(env))return json({error:"authentication_not_configured"},503);const user=await authenticateAccess(request,env);return user??json({error:"unauthorized"},401)}
async function rateLimit(env:Env,subject:string):Promise<Response|null>{if(!env.DB)return json({error:"rate_limit_storage_not_configured"},503);try{const decision=await consumeChatRateLimit(env.DB,subject,Date.now(),RATE_LIMIT_PER_HOUR);return decision.allowed?null:json({error:"rate_limit_exceeded"},429)}catch(error){console.error("Atomic chat rate limiting failed closed",error);return json({error:"rate_limit_unavailable"},503)}}
async function chat(request:Request,env:Env):Promise<Response>{if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);const user=await requireAccess(request,env);if(user instanceof Response)return user;if(!env.DB)return json({error:"database_not_configured"},503);const limited=await rateLimit(env,user.subject);if(limited)return limited;let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}const payload=parseChatPayload(body);if(!payload)return json({error:"invalid_request",message:"Message must contain 1 to 4000 characters and session_id must be a UUID."},400);const sessionId=payload.session_id??crypto.randomUUID(),ts=new Date().toISOString();const conversationHistory=await readChatContext(env.CACHE,user.subject,sessionId);let reply:string;let replySource="commands";try{if(payload.message.startsWith("/")){const command=parseCommand(payload.message);reply=await executeCommand(env.DB,command,env.CACHE,undefined,command.kind==="report"?{newsLoader:report=>loadDecisionNews(report,env)}:{});}else if(!env.GEMINI_API_KEY&&!env.ILMU_API_KEY){replySource="configuration";reply="AI commentary is not configured yet. Add ILMU_API_KEY or GEMINI_API_KEY as a Cloudflare Worker secret to enable portfolio questions. You can still use /report and the other commands.";}else {replySource="gemini";let loadedNewsContext:PortfolioNewsContext|null=null;reply=await executeCommand(env.DB,{kind:"report"},env.CACHE,async(report,fallback)=>{const newsContext=loadedNewsContext??await loadDecisionNews(report,env);const fxRate=await getUsdMyrRate(env.CACHE).catch(()=>null);const newsDecision=buildNewsAwarePortfolioDecision(report,newsContext,fxRate?{rate:fxRate.rate,asOf:fxRate.asOf}:null);
const overlayByTicker=new Map(newsDecision.positions.map(position=>[position.ticker,position.decision]));
const overlayUpdates=report.positions.filter(position=>position.asOf&&overlayByTicker.has(position.portfolio.ticker)).map(position=>env.DB!.prepare("UPDATE decision_journal SET news_decision=? WHERE ticker=? AND as_of_date=? AND policy_version='decision_v1'").bind(overlayByTicker.get(position.portfolio.ticker)??null,position.portfolio.ticker,position.asOf));
if(overlayUpdates.length)await env.DB!.batch(overlayUpdates);
const positionScenarios=buildReportPositionScenarioContext(report,fxRate?.rate??null);const result=await generateRoutedPortfolioAdvice(payload.message,report,env,env.DB!,fetch,{newsContext,newsDecision,positionScenarios,conversationHistory:conversationHistory.map(item=>({role:item.role,content:item.content}))});if(result.ok&&result.text){replySource=result.provider??"gemini";const attentionSummary=formatDecisionV2AttentionSummary(report),decisionPanel=formatDecisionV2Panel(report);return [attentionSummary,result.text,decisionPanel].filter(Boolean).join("\n\n");}replySource="report_fallback";const retry=result.retryAfterMs?" Provider retry window: about "+Math.ceil(result.retryAfterMs/60000)+" minute(s).":"";const decisionLines=newsDecision.positions.map(position=>"\n"+position.ticker+": "+position.decision.toUpperCase()+" | "+position.newsImpact+" | "+position.technicalStatus+" | LEVELS "+position.levelConfidence.toUpperCase()+" ("+position.levelBasis.barsAvailable+" bars) | WEIGHT "+(position.concentration.weightPct===null?"N/A":position.concentration.weightPct.toFixed(1)+"% "+position.concentration.basis)+" | SL "+(position.sl??"N/A")+" | TP1 "+(position.tp1??"N/A")+" | TP2 "+(position.tp2??"N/A")+"\n"+position.reasons.map(reason=>"- "+reason).join("\n")).join("\n");const fmt=(value:number|null|undefined,decimals=2)=>value===null||value===undefined||!Number.isFinite(value)?"N/A":Number(value.toFixed(decimals)).toString();const scenarioLines=positionScenarios.map(position=>"\n"+position.ticker+" ("+position.currency+") scenarios; weight basis: "+position.weightBasis.replace(/_/g," ")+". "+(position.limitation??"")+(position.scenarios.length?"\n"+position.scenarios.map(scenario=>scenario.action+": qty "+fmt(scenario.quantity,4)+", avg cost "+fmt(scenario.averageCost,4)+", value "+fmt(scenario.positionValue)+", sleeve weight "+fmt(scenario.positionWeightPct)+"%, cash after gross proceeds "+fmt(scenario.cashAfter)+", estimated sell fees "+fmt(scenario.estimatedSellFees?.totalKnownFees??null)+" "+(scenario.estimatedSellFees?.currency??"")+" ("+(scenario.estimatedSellFees?.completeness??"not applicable")+"), net trim proceeds "+fmt(scenario.netTrimProceeds)+" "+(scenario.estimatedSellFees?.currency??"")+", cash after net fees "+fmt(scenario.cashAfterNetOfFees)+", gross loss at stop "+fmt(scenario.grossLossAtStop)+", gain at stop "+fmt(scenario.gainAtStop)+", net P/L at stop "+fmt(scenario.netPnlAtStop)+", price-to-stop exposure "+fmt(scenario.priceToStopExposure)+". "+scenario.note).join("\n"):"") ).join("\n");const newsLines=newsContext.positions.map(position=>"\n"+position.ticker+": "+(position.newsStatus==="unavailable"?"News retrieval unavailable: "+(position.retrievalError??"provider error")+".":position.newsStatus==="no_recent_articles"?"No recent headlines found (not evidence of no material news).":position.articles.slice(0,3).map(article=>"- "+article.title+" ("+(article.publishedAt??"undated")+", "+article.publisher+") "+article.url).join("\n"))).join("\n");return fallback+"\n\nDeterministic news-aware assessment:"+decisionLines+"\n\nRead-only position scenario comparison (no trade instruction):"+scenarioLines+"\nBUY_MORE is not assessed without a user-supplied purchase size; REDUCE_25 is illustrative; show gross proceeds separately from estimated net proceeds after Moomoo MY fees. If a fee estimate is partial, do not claim net proceeds or net cash-after values.\n\nNews headlines (unverified discovery; open sources before acting):"+newsLines+"\n\nAI commentary is unavailable ("+(result.reason??"unknown error")+", "+(result.attemptedModels?.length??0)+" model(s) attempted, HTTP "+(result.providerStatus??"unknown")+(result.providerMessage?": "+result.providerMessage:"")+".)"+retry+" The deterministic report is shown instead.";},{newsLoader:async report=>{loadedNewsContext=await loadDecisionNews(report,env);return loadedNewsContext;}})} }catch(error){reply=error instanceof CommandInputError?error.message:"The command could not be completed. Check the input and try again."}try{await writeChatContext(env.CACHE,user.subject,sessionId,[...conversationHistory,{role:"user",content:payload.message,ts},{role:"assistant",content:reply,ts:new Date().toISOString()}])}catch(error){console.warn("Ephemeral chat context cache write failed",{reason:error instanceof Error?error.message:"unknown"})}return json({reply,session_id:sessionId,meta:{source:replySource,as_of:ts}})}


async function auditedMutation(request:Request,env:Env,actor:string,operation:string,ticker:string|null,payload:unknown,action:()=>Promise<Response>):Promise<Response>{
 if(!env.DB)return json({error:"database_not_configured"},503);
 const key=request.headers.get("Idempotency-Key")??"";
 if(!/^[A-Za-z0-9._:-]{16,128}$/.test(key))return json({error:"idempotency_key_required",message:"Refresh the review step and confirm again to create a safe request key."},400);
 let requestJson:string;
 try{requestJson=JSON.stringify({method:request.method,path:new URL(request.url).pathname,payload});if(requestJson.length>12000)return json({error:"mutation_payload_too_large"},413)}catch{return json({error:"invalid_request"},400)}
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(requestJson));
 const requestHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
 const createdAt=new Date().toISOString();
 try{
  const inserted=await env.DB.prepare("INSERT OR IGNORE INTO portfolio_mutations (actor,idempotency_key,request_hash,operation,ticker,request_json,status,created_at) VALUES (?,?,?,?,?,?,'processing',?)").bind(actor,key,requestHash,operation,ticker,requestJson,createdAt).run();
  if((inserted.meta?.changes??0)!==1){
   const existing=await env.DB.prepare("SELECT request_hash,status,response_status,response_body FROM portfolio_mutations WHERE actor=? AND idempotency_key=?").bind(actor,key).first<{request_hash:string;status:string;response_status:number|null;response_body:string|null}>();
   if(!existing)return json({error:"mutation_state_unavailable"},503);
   if(existing.request_hash!==requestHash)return json({error:"idempotency_key_conflict",message:"This request key was already used for different portfolio details."},409);
   if(existing.status==="completed"&&existing.response_status!==null&&existing.response_body!==null)return new Response(existing.response_body,{status:existing.response_status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Idempotency-Replayed":"true"}});
   return json({error:"mutation_in_progress",message:"This action is already being processed. Check Holdings and Activity before trying again."},409);
  }
  const response=await action();
  const responseBody=await response.text();
  await env.DB.prepare("UPDATE portfolio_mutations SET status='completed',response_status=?,response_body=?,completed_at=? WHERE actor=? AND idempotency_key=? AND status='processing'").bind(response.status,responseBody,new Date().toISOString(),actor,key).run();
  return new Response(responseBody,{status:response.status,headers:response.headers});
 }catch(error){
  console.error("Portfolio mutation audit failed",{operation,ticker,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"mutation_audit_unavailable",message:"The action could not be safely confirmed. Check Holdings and Activity before retrying."},503);
 }
}

async function createPosition(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>;
 const ticker=typeof input.ticker==="string"?input.ticker.trim().toUpperCase():"";
 const name=typeof input.name==="string"?input.name.trim():"";
 const assetType=input.assetType,currency=input.currency;
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!name||name.length>120||!["equity","etf","mmf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency)))return json({error:"invalid_request",message:"Enter a valid ticker, name, asset type and currency."},400);
 let yahooSymbol:string|null=null;
 if(assetType!=="mmf"){
  const supplied=typeof input.yahooSymbol==="string"&&input.yahooSymbol.trim()?input.yahooSymbol.trim().toUpperCase():null;
  if(supplied){if(!/^[A-Z0-9.^=_-]{1,32}$/.test(supplied))return json({error:"invalid_yahoo_symbol"},400);yahooSymbol=supplied.replace(/\.BMS$/,".KL")}
  else if(currency==="MYR"){
   try{yahooSymbol=await resolveBursaYahooSymbol(ticker,name,env.CACHE)}catch(error){console.error("Bursa Yahoo symbol lookup failed",{ticker,reason:error instanceof Error?error.message:"unknown"})}
   if(!yahooSymbol)return json({error:"yahoo_symbol_unresolved",message:"Yahoo Finance could not confidently match this Bursa ticker to a company. Check the instrument name and try again."},422);
  }else yahooSymbol=ticker;
 }
 return auditedMutation(request,env,user.subject,"position.create",ticker,input,async()=>{try{const message=await executeCommand(env.DB!,{kind:"newpos",ticker,yahooSymbol,assetType:assetType as "equity"|"etf"|"mmf",currency:currency as "USD"|"MYR",name},env.CACHE);return json({message,ticker},201)}catch(error){return json({error:"position_create_failed",message:error instanceof CommandInputError?error.message:"The position could not be created."},400)}})
}
async function tradePosition(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,side=input.side,qty=Number(input.quantity),price=Number(input.price),fee=Number(input.fee??0);
 if(!["buy","sell"].includes(String(side))||!Number.isFinite(qty)||qty<=0||!Number.isFinite(price)||price<=0||!Number.isFinite(fee)||fee<0)return json({error:"invalid_trade",message:"Enter a valid buy/sell action, positive quantity and price, and a non-negative fee."},400);
 return auditedMutation(request,env,user.subject,"position.trade",normalized,input,async()=>{try{const kind=side==="buy"?"add":"sell";const message=await executeCommand(env.DB!,{kind,ticker:normalized,qty,price,fee},env.CACHE);return json({message,ticker:normalized,side},201)}catch(error){return json({error:"trade_failed",message:error instanceof CommandInputError?error.message:"The transaction could not be recorded."},400)}})
}
async function updatePositionNav(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const price=body&&typeof body==="object"&&!Array.isArray(body)?Number((body as Record<string,unknown>).price):NaN;
 if(!Number.isFinite(price)||price<=0)return json({error:"invalid_nav"},400);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);return auditedMutation(request,env,user.subject,"position.nav",normalized,{price},async()=>{try{return json({message:await executeCommand(env.DB!,{kind:"nav",ticker:normalized,price},env.CACHE),ticker:normalized})}catch(error){return json({error:"nav_update_failed",message:error instanceof CommandInputError?error.message:"The NAV could not be updated."},400)}})
}
async function deletePosition(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||(body as Record<string,unknown>).confirmation!=="DELETE HOLDING")return json({error:"confirmation_required",message:"Confirm deletion of this empty holding draft."},400);
 return auditedMutation(request,env,user.subject,"position.delete",normalized,{confirmation:"DELETE HOLDING"},async()=>{
  try{
   const holding=await env.DB!.prepare("SELECT qty FROM holdings WHERE ticker=?").bind(normalized).first<{qty:number}>();
   if(!holding)return json({error:"position_not_found",message:"This holding no longer exists. Refresh Holdings."},404);
   if(Number(holding.qty)!==0)return json({error:"position_not_empty",message:"This holding has a non-zero quantity. Record a sell transaction to close it; deletion is blocked to protect your portfolio accounting."},409);
   const [trades,cash,monitoring,trailing]=await Promise.all([
    env.DB!.prepare("SELECT COUNT(*) AS count FROM transactions WHERE ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM cash_movements WHERE reference_ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM position_monitoring_history WHERE ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM position_trailing_state WHERE ticker=?").bind(normalized).first<{count:number}>()
   ]);
   if((trades?.count??0)>0||(cash?.count??0)>0||(monitoring?.count??0)>0||(trailing?.count??0)>0)return json({error:"position_has_history",message:"This holding has linked transaction, cash or monitoring history. It cannot be deleted without damaging your portfolio records. Keep it in the portfolio history."},409);
   const result=await env.DB!.prepare("DELETE FROM holdings WHERE ticker=? AND qty=0").bind(normalized).run();
   if((result.meta?.changes??0)!==1)return json({error:"position_not_deleted",message:"The holding changed before deletion. Refresh Holdings and try again."},409);
   return json({deleted:true,ticker:normalized,message:"Empty holding draft deleted. Portfolio transactions and cash history were not changed."});
  }catch(error){console.error("Position deletion failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});return json({error:"position_delete_failed",message:"The holding could not be deleted safely. Refresh Holdings and try again."},500)}
 });
}
async function updatePositionMetadata(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,sets:string[]=[],values:unknown[]=[];
 if(input.name!==undefined){if(typeof input.name!=="string"||!input.name.trim()||input.name.trim().length>120)return json({error:"invalid_name"},400);sets.push("name=?");values.push(input.name.trim())}
 if(input.yahooSymbol!==undefined){if(input.yahooSymbol!==null&&(typeof input.yahooSymbol!=="string"||! /^[A-Z0-9.^=_-]{1,32}$/i.test(input.yahooSymbol.trim())))return json({error:"invalid_yahoo_symbol"},400);sets.push("yahoo_symbol=?");values.push(typeof input.yahooSymbol==="string"?input.yahooSymbol.trim().toUpperCase().replace(/\.BMS$/,".KL"):null)}
 if(input.volClass!==undefined){if(!["low","normal","high"].includes(String(input.volClass)))return json({error:"invalid_volatility_class"},400);sets.push("vol_class=?");values.push(input.volClass)}
 if(!sets.length)return json({error:"no_changes"},400);
 return auditedMutation(request,env,user.subject,"position.update",normalized,input,async()=>{try{const updateValues=[...values,new Date().toISOString(),normalized];const result=await env.DB!.prepare("UPDATE holdings SET "+sets.join(",")+",updated_at=? WHERE ticker=?").bind(...updateValues).run();if((result.meta?.changes??0)!==1)return json({error:"position_not_found"},404);return json({message:"Position details updated.",ticker:normalized})}catch{return json({error:"position_update_failed"},500)}})
}

type ImportPosition={ticker:string;name:string;assetType:"equity"|"etf"|"mmf";currency:"USD"|"MYR";yahooSymbol:string|null;volClass:"low"|"normal"|"high"};
function parseImportPositions(value:unknown):{rows:ImportPosition[];errors:string[]}{
 const errors:string[]=[];
 if(!Array.isArray(value)||value.length<1||value.length>50)return{rows:[],errors:["Upload between 1 and 50 position rows."]};
 const rows:ImportPosition[]=[],seen=new Set<string>();
 value.forEach((raw,index)=>{
  const row=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
  const ticker=typeof row.ticker==="string"?row.ticker.trim().toUpperCase():"";
  const name=typeof row.name==="string"?row.name.trim():"";
  const assetType=row.assetType,currency=row.currency,volClass=row.volClass??"normal";
  const yahooRaw=typeof row.yahooSymbol==="string"?row.yahooSymbol.trim().toUpperCase():"";
  const prefix="Row "+(index+1)+": ";
  if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)){errors.push(prefix+"invalid ticker.");return}
  if(seen.has(ticker)){errors.push(prefix+"duplicate ticker "+ticker+" in this file.");return}seen.add(ticker);
  if(!name||name.length>120){errors.push(prefix+"enter an instrument name up to 120 characters.");return}
  if(!["equity","etf","mmf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency))||!["low","normal","high"].includes(String(volClass))){errors.push(prefix+"invalid asset type, currency or volatility class.");return}
  if(yahooRaw&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooRaw)){errors.push(prefix+"invalid Yahoo symbol.");return}
  if(assetType!=="mmf"&&!yahooRaw&&!ticker){errors.push(prefix+"Yahoo symbol is required for this instrument.");return}
  rows.push({ticker,name,assetType:assetType as ImportPosition["assetType"],currency:currency as ImportPosition["currency"],yahooSymbol:assetType==="mmf"?null:(yahooRaw||ticker).replace(/\.BMS$/,".KL"),volClass:volClass as ImportPosition["volClass"]});
 });
 return{rows,errors};
}
async function resolveImportedYahooSymbols(rows:ImportPosition[],cache:Env["CACHE"]):Promise<{rows:ImportPosition[];errors:string[]}>{
 const resolvedRows=[...rows],errors:string[]=[];
 const pending=rows.map((row,index)=>({row,index})).filter(({row})=>row.assetType!=="mmf"&&row.currency==="MYR"&&(!row.yahooSymbol||row.yahooSymbol===row.ticker||row.yahooSymbol===row.ticker+".KL"));
 for(let offset=0;offset<pending.length;offset+=3){
  await Promise.all(pending.slice(offset,offset+3).map(async({row,index})=>{
   try{
    const symbol=await resolveBursaYahooSymbol(row.ticker,row.name,cache);
    if(symbol)resolvedRows[index]={...row,yahooSymbol:symbol};
    else errors.push("Ticker "+row.ticker+": Yahoo Finance could not confidently match the Bursa company name.");
   }catch(error){errors.push("Ticker "+row.ticker+": "+(error instanceof Error?error.message:"Yahoo Finance lookup failed."))}
  }));
 }
 for(let i=0;i<resolvedRows.length;i++){
  const row=resolvedRows[i];
  if(row.assetType!=="mmf"&&row.currency!=="MYR"&&!row.yahooSymbol)resolvedRows[i]={...row,yahooSymbol:row.ticker};
 }
 return{rows:resolvedRows,errors};
}
async function previewImport(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const parsed=parseImportPositions(body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).positions:undefined);
  if(!parsed.errors.length){const resolved=await resolveImportedYahooSymbols(parsed.rows,env.CACHE);parsed.rows=resolved.rows;parsed.errors.push(...resolved.errors);}
 if(parsed.errors.length)return json({valid:false,errors:parsed.errors,rows:parsed.rows},400);
 const placeholders=parsed.rows.map(()=>"?").join(",");
 const existing=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker IN ("+placeholders+")").bind(...parsed.rows.map(row=>row.ticker)).all<{ticker:string}>();
 const conflicts=(existing.results??[]).map(row=>row.ticker);
 return json({valid:conflicts.length===0,rows:parsed.rows,conflicts,createdCount:parsed.rows.length-conflicts.length,errors:conflicts.length?["Existing tickers are never overwritten: "+conflicts.join(", ")+". Remove them from the file or resolve them manually."]:[]});
}
async function confirmImport(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const parsed=parseImportPositions(body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).positions:undefined);
  if(!parsed.errors.length){const resolved=await resolveImportedYahooSymbols(parsed.rows,env.CACHE);parsed.rows=resolved.rows;parsed.errors.push(...resolved.errors);}
 if(parsed.errors.length)return json({error:"invalid_import",errors:parsed.errors},400);
 const placeholders=parsed.rows.map(()=>"?").join(",");
 const existing=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker IN ("+placeholders+")").bind(...parsed.rows.map(row=>row.ticker)).all<{ticker:string}>();
 if((existing.results??[]).length)return json({error:"import_conflict",message:"One or more tickers already exist. Nothing was imported. Refresh the preview."},409);
 return auditedMutation(request,env,user.subject,"portfolio.import_positions",null,{positions:parsed.rows},async()=>{
  try{
   const now=new Date().toISOString();
   const statements=parsed.rows.map(row=>env.DB!.prepare("INSERT INTO holdings (ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at) VALUES (?,?,?,?,?,0,0,NULL,?,?)").bind(row.ticker,row.yahooSymbol,row.name,row.assetType,row.currency,row.volClass,now));
   await env.DB!.batch(statements);
   return json({imported:parsed.rows.length,tickers:parsed.rows.map(row=>row.ticker),message:parsed.rows.length+" zero-quantity position draft(s) imported. Record purchases from Holdings to establish the transaction ledger."},201);
  }catch{return json({error:"import_failed",message:"The import could not be completed. Refresh Holdings before retrying."},500)}
 });
}
async function exportBackup(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 try{
  const [holdings,transactions,cashMovements,dividends,settings,monitoring,trailing,history]=await Promise.all([
   env.DB.prepare("SELECT ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at FROM holdings ORDER BY ticker").all(),
   env.DB.prepare("SELECT id,ticker,side,qty,price,fee,ts,currency,usd_myr_rate FROM transactions ORDER BY id").all(),
   env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts,actor FROM cash_movements ORDER BY id").all(),
   env.DB.prepare("SELECT id,ticker,currency,gross_amount,tax_amount,net_amount,shares,per_share,ex_date,pay_date,ts,actor FROM dividends ORDER BY id").all(),
   env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('base_currency','max_loss_pct','rr_min') ORDER BY key").all(),
   env.DB.prepare("SELECT ticker,as_of_date,recorded_at,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,atr14,rsi14,signal,stop_distance_atr,evidence_score,evidence_confidence,evidence_json FROM position_monitoring_history ORDER BY ticker,as_of_date").all(),
   env.DB.prepare("SELECT ticker,quantity,average_cost,highest_close,high_watermark_date,trailing_stop,last_close,last_candle_date,atr_multiplier,updated_at FROM position_trailing_state ORDER BY ticker").all(),
   env.DB.prepare("SELECT currency,snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness FROM portfolio_value_history ORDER BY currency,snapshot_date").all(),
  ]);
  const backup={format:"sembang-portfolio-backup",schemaVersion:1,exportedAt:new Date().toISOString(),notice:"Contains portfolio financial records. Store securely. Does not include chat history, authentication credentials, API keys or mutation audit records.",data:{holdings:holdings.results??[],transactions:transactions.results??[],cashMovements:cashMovements.results??[],dividends:dividends.results??[],settings:settings.results??[],monitoringHistory:monitoring.results??[],trailingState:trailing.results??[],portfolioValueHistory:history.results??[]}};
  const body=JSON.stringify(backup);
  if(body.length>5_000_000||Object.values(backup.data).some(rows=>rows.length>750))return json({error:"backup_too_large",message:"This portfolio exceeds the current portable restore limits. Export a data report and contact support before attempting a full restore."},413);
  return new Response(body,{headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Disposition":"attachment; filename=\"sembang-portfolio-backup.json\""}});
 }catch{return json({error:"backup_export_failed",message:"The portfolio backup could not be generated."},500)}
}


type BackupRecord=Record<string,unknown>;
type BackupData={holdings:BackupRecord[];transactions:BackupRecord[];cashMovements:BackupRecord[];dividends:BackupRecord[];settings:BackupRecord[];monitoringHistory:BackupRecord[];trailingState:BackupRecord[];portfolioValueHistory:BackupRecord[]};
const BACKUP_ARRAYS=["holdings","transactions","cashMovements","dividends","settings","monitoringHistory","trailingState","portfolioValueHistory"] as const;
const RESTORE_CONFIRMATION="RESTORE PORTFOLIO";
function isRecord(value:unknown):value is BackupRecord{return !!value&&typeof value==="object"&&!Array.isArray(value)}
function finite(value:unknown,nullable=false):boolean{return(nullable&&value===null)||(typeof value==="number"&&Number.isFinite(value))}
function validIsoDateString(value:unknown):value is string{if(typeof value!=="string"||! /^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(value+"T00:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value}
function validId(value:unknown):boolean{return typeof value==="number"&&Number.isSafeInteger(value)&&value>0}
function parseBackup(value:unknown):{backup:BackupData|null;errors:string[];counts:Record<string,number>}{
 const errors:string[]=[],counts:Record<string,number>={};
 if(!isRecord(value)||value.format!=="sembang-portfolio-backup"||value.schemaVersion!==1||!isRecord(value.data))return{backup:null,errors:["This is not a supported Sembang portfolio backup (schema version 1)."],counts};
 const data=value.data as BackupRecord,parsed={} as BackupData;
 for(const key of BACKUP_ARRAYS){
  const rows=data[key]??(key==="dividends"?[]:undefined);
  if(!Array.isArray(rows)){errors.push(key+" must be an array.");counts[key]=0;continue}
  if(rows.length>750){errors.push(key+" exceeds the 750-record restore limit.");counts[key]=rows.length;continue}
  if(rows.some(row=>!isRecord(row))){errors.push(key+" contains an invalid record.");counts[key]=rows.length;continue}
  let normalizedRows=rows;
  if(key==="monitoringHistory")normalizedRows=rows.map(row=>({...row,evidence_score:row.evidence_score??null,evidence_confidence:row.evidence_confidence??null,evidence_json:row.evidence_json??null}));
  else if(key==="transactions")normalizedRows=rows.map(row=>({...row,currency:row.currency??null,usd_myr_rate:row.usd_myr_rate??null}));
  else if(key==="cashMovements")normalizedRows=rows.map(row=>({...row,reference_ticker:row.reference_ticker??null}));
  parsed[key]=normalizedRows as BackupRecord[];counts[key]=rows.length;
 }
 if(errors.length)return{backup:null,errors,counts};
 const tickers=new Set<string>();
 for(const [i,row] of parsed.holdings.entries()){
  const t=row.ticker;
  if(typeof t!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(t)||tickers.has(t))errors.push("Holdings row "+(i+1)+" has an invalid or duplicate ticker.");
  else tickers.add(t);
  if(typeof row.name!=="string"||!row.name.trim()||row.name.length>120)errors.push("Holding "+String(t)+" has an invalid name.");
  if(row.yahoo_symbol!==null&&typeof row.yahoo_symbol!=="string")errors.push("Holding "+String(t)+" has an invalid Yahoo symbol.");
  if(!["equity","etf","mmf"].includes(String(row.asset_type))||!["USD","MYR"].includes(String(row.currency))||!["low","normal","high"].includes(String(row.vol_class)))errors.push("Holding "+String(t)+" has invalid asset metadata.");
  if(!finite(row.qty)||Number(row.qty)<0||!finite(row.avg_cost)||Number(row.avg_cost)<0||!finite(row.manual_price,true)||(row.manual_price!==null&&Number(row.manual_price)<=0)||typeof row.updated_at!=="string")errors.push("Holding "+String(t)+" has invalid quantity, cost, manual price or date.");
 }
 const transactionIds=new Set<number>();
 for(const [i,row] of parsed.transactions.entries()){
  if(!validId(row.id)||transactionIds.has(Number(row.id)))errors.push("Transaction row "+(i+1)+" has an invalid or duplicate ID.");else transactionIds.add(Number(row.id));
  if(typeof row.ticker!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(row.ticker)||!["buy","sell"].includes(String(row.side))||!finite(row.qty)||Number(row.qty)<=0||!finite(row.price)||Number(row.price)<0||!finite(row.fee)||Number(row.fee)<0||typeof row.ts!=="string"||!(row.currency===null||row.currency==="USD"||row.currency==="MYR")||!(row.usd_myr_rate===null||row.usd_myr_rate===undefined||(finite(row.usd_myr_rate)&&Number(row.usd_myr_rate)>0)))errors.push("Transaction row "+(i+1)+" has invalid fields.");
 }
 const cashIds=new Set<number>();
 for(const [i,row] of parsed.cashMovements.entries()){
  if(!validId(row.id)||cashIds.has(Number(row.id)))errors.push("Cash movement row "+(i+1)+" has an invalid or duplicate ID.");else cashIds.add(Number(row.id));
  if(!["USD","MYR"].includes(String(row.currency))||!["opening_balance","deposit","withdrawal","dividend","interest","fee","adjustment","trade_buy","trade_sell"].includes(String(row.movement_type))||!finite(row.amount)||typeof row.description!=="string"||row.description.length>240||!(row.reference_ticker===null||typeof row.reference_ticker==="string")||typeof row.ts!=="string"||!(row.actor===null||typeof row.actor==="string"))errors.push("Cash movement row "+(i+1)+" has invalid fields.");
 }
 const dividendIds=new Set<number>();
 for(const [i,row] of parsed.dividends.entries()){
  if(!validId(row.id)||dividendIds.has(Number(row.id)))errors.push("Dividend row "+(i+1)+" has an invalid or duplicate ID.");else dividendIds.add(Number(row.id));
  if(typeof row.ticker!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(row.ticker)||!["USD","MYR"].includes(String(row.currency))||
     !finite(row.gross_amount)||Number(row.gross_amount)<0||!finite(row.tax_amount)||Number(row.tax_amount)<0||
     !finite(row.net_amount)||Number(row.net_amount)<0||Math.abs(Number(row.gross_amount)-Number(row.tax_amount)-Number(row.net_amount))>0.02||
     !(row.shares===null||row.shares===undefined||(finite(row.shares)&&Number(row.shares)>0))||
     !(row.per_share===null||row.per_share===undefined||(finite(row.per_share)&&Number(row.per_share)>0))||
     !(row.ex_date===null||row.ex_date===undefined||validIsoDateString(row.ex_date))||!validIsoDateString(row.pay_date)||typeof row.ts!=="string"||
     !(row.actor===null||row.actor===undefined||typeof row.actor==="string"))errors.push("Dividend row "+(i+1)+" has invalid fields.");
 }
 const settingKeys=new Set<string>();
 for(const [i,row] of parsed.settings.entries()){
  if(typeof row.key!=="string"||!["base_currency","max_loss_pct","rr_min"].includes(row.key)||settingKeys.has(String(row.key))||typeof row.value!=="string")errors.push("Setting row "+(i+1)+" is invalid or unsupported.");
  else settingKeys.add(row.key);
  if(row.key==="base_currency"&&!["USD","MYR"].includes(String(row.value)))errors.push("Base currency setting is invalid.");
  if(row.key==="max_loss_pct"&&(!Number.isFinite(Number(row.value))||Number(row.value)<=0||Number(row.value)>100))errors.push("Maximum loss setting is invalid.");
  if(row.key==="rr_min"&&(!Number.isFinite(Number(row.value))||Number(row.value)<=0||Number(row.value)>20))errors.push("Minimum reward/risk setting is invalid.");
 }
 for(const key of ["base_currency","max_loss_pct","rr_min"])if(!settingKeys.has(key))errors.push("Backup is missing the "+key+" setting.");
 for(const [i,row] of parsed.monitoringHistory.entries()){
  if(typeof row.ticker!=="string"||!tickers.has(row.ticker)||typeof row.as_of_date!=="string"||typeof row.recorded_at!=="string"||typeof row.status!=="string"||!finite(row.close_price,true)||!finite(row.stop_loss,true)||!finite(row.take_profit1,true)||!finite(row.take_profit2,true)||!finite(row.gain_lock_floor,true)||!finite(row.atr14,true)||!finite(row.rsi14,true)||!(row.signal===null||typeof row.signal==="string")||!finite(row.stop_distance_atr,true)||!(row.evidence_score===undefined||finite(row.evidence_score,true))||!(row.evidence_confidence===undefined||row.evidence_confidence===null||["high","moderate","low"].includes(String(row.evidence_confidence)))||!(row.evidence_json===undefined||row.evidence_json===null||typeof row.evidence_json==="string"))errors.push("Monitoring history row "+(i+1)+" is invalid or references a missing holding.");
 }
 const trailingTickers=new Set<string>();
 for(const [i,row] of parsed.trailingState.entries()){
  if(typeof row.ticker!=="string"||!tickers.has(row.ticker)||trailingTickers.has(String(row.ticker))||!finite(row.quantity)||Number(row.quantity)<0||!finite(row.average_cost)||Number(row.average_cost)<0||!finite(row.highest_close)||Number(row.highest_close)<=0||typeof row.high_watermark_date!=="string"||!finite(row.trailing_stop,true)||!finite(row.last_close)||Number(row.last_close)<=0||typeof row.last_candle_date!=="string"||!finite(row.atr_multiplier)||Number(row.atr_multiplier)<=0||typeof row.updated_at!=="string")errors.push("Trailing state row "+(i+1)+" is invalid or references a missing holding.");
  trailingTickers.add(String(row.ticker));
 }
 const historyKeys=new Set<string>();
 for(const [i,row] of parsed.portfolioValueHistory.entries()){
  const key=String(row.currency)+":"+String(row.snapshot_date);
  if(!["USD","MYR"].includes(String(row.currency))||typeof row.snapshot_date!=="string"||historyKeys.has(key)||typeof row.recorded_at!=="string"||!finite(row.total_value,true)||!finite(row.invested_value)||!finite(row.cash_balance)||!finite(row.net_external_flow)||!Number.isSafeInteger(Number(row.position_count))||Number(row.position_count)<0||!Number.isSafeInteger(Number(row.priced_positions))||Number(row.priced_positions)<0||!Number.isSafeInteger(Number(row.unpriced_positions))||Number(row.unpriced_positions)<0||!["complete","incomplete","manual_data"].includes(String(row.completeness)))errors.push("Portfolio history row "+(i+1)+" is invalid or duplicated.");
  historyKeys.add(key);
 }
 return{backup:errors.length?null:parsed,errors,counts};
}
async function restorePreview(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>5_000_000)return json({error:"backup_too_large",message:"Backup files must be smaller than 5 MB."},413);body=JSON.parse(raw)}catch{return json({error:"invalid_json"},400)}
 const parsed=parseBackup(isRecord(body)?body.backup:undefined);
 if(parsed.errors.length)return json({valid:false,errors:parsed.errors,counts:parsed.counts},400);
 try{
  const current:Record<string,number>={};
  const tables=["holdings","transactions","cash_movements","dividends","settings","position_monitoring_history","position_trailing_state","portfolio_value_history"];
  for(const table of tables){const result=await env.DB.prepare("SELECT COUNT(*) AS count FROM "+table).first<{count:number}>();current[table]=result?.count??0}
  return json({valid:true,counts:parsed.counts,current,exportedAt:isRecord(body)&&typeof body.exportedAt==="string"?body.exportedAt:null,confirmation:RESTORE_CONFIRMATION,warning:"This replaces all current holdings, trades, cash movements, dividend records, settings and portfolio history. Chat history and audit records are retained."});
 }catch{return json({error:"restore_preview_unavailable"},500)}
}
function multiInsert(db:D1Database,table:string,columns:string[],rows:BackupRecord[]):D1PreparedStatement[]{
 const statements:D1PreparedStatement[]=[];
 for(let offset=0;offset<rows.length;offset+=6){
  const chunk=rows.slice(offset,offset+6),tuple="("+columns.map(()=>"?").join(",")+")";
  const sql="INSERT INTO "+table+" ("+columns.join(",")+") VALUES "+chunk.map(()=>tuple).join(",");
  const values:unknown[]=[];
  for(const row of chunk)for(const column of columns)values.push(row[column]);
  statements.push(db.prepare(sql).bind(...values));
 }
 return statements;
}
async function restoreConfirm(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let raw:string,body:unknown;try{raw=await request.text();if(new TextEncoder().encode(raw).byteLength>5_000_000)return json({error:"backup_too_large",message:"Backup files must be smaller than 5 MB."},413);body=JSON.parse(raw)}catch{return json({error:"invalid_json"},400)}
 if(!isRecord(body)||body.confirmation!==RESTORE_CONFIRMATION)return json({error:"confirmation_required",message:"Type RESTORE PORTFOLIO to confirm replacement of the current portfolio."},400);
 const parsed=parseBackup(body.backup);
 if(parsed.errors.length||!parsed.backup)return json({error:"invalid_backup",errors:parsed.errors},400);
 const backup=parsed.backup,digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
 const backupHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
 const counts=parsed.counts;
 return auditedMutation(request,env,user.subject,"portfolio.restore",null,{backupSha256:backupHash,counts},async()=>{
  try{
   const statements:D1PreparedStatement[]=[
    env.DB!.prepare("DELETE FROM portfolio_value_history"),
    env.DB!.prepare("DELETE FROM position_monitoring_history"),
    env.DB!.prepare("DELETE FROM position_trailing_state"),
    env.DB!.prepare("DELETE FROM dividends"),
    env.DB!.prepare("DELETE FROM cash_movements"),
    env.DB!.prepare("DELETE FROM transactions"),
    env.DB!.prepare("DELETE FROM holdings"),
    env.DB!.prepare("DELETE FROM settings WHERE key NOT IN ('cash_usd','cash_myr')"),
   ];
   statements.push(...multiInsert(env.DB!,"holdings",["ticker","yahoo_symbol","name","asset_type","currency","qty","avg_cost","manual_price","vol_class","updated_at"],backup.holdings));
   statements.push(...multiInsert(env.DB!,"transactions",["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"],backup.transactions));
   statements.push(...multiInsert(env.DB!,"cash_movements",["id","currency","movement_type","amount","description","reference_ticker","ts","actor"],backup.cashMovements));
   statements.push(...multiInsert(env.DB!,"dividends",["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"],backup.dividends));
   statements.push(...multiInsert(env.DB!,"settings",["key","value"],backup.settings));
   statements.push(...multiInsert(env.DB!,"position_monitoring_history",["ticker","as_of_date","recorded_at","close_price","status","stop_loss","take_profit1","take_profit2","gain_lock_floor","atr14","rsi14","signal","stop_distance_atr","evidence_score","evidence_confidence","evidence_json"],backup.monitoringHistory));
   statements.push(...multiInsert(env.DB!,"position_trailing_state",["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","last_close","last_candle_date","atr_multiplier","updated_at"],backup.trailingState));
   statements.push(...multiInsert(env.DB!,"portfolio_value_history",["currency","snapshot_date","recorded_at","total_value","invested_value","cash_balance","net_external_flow","position_count","priced_positions","unpriced_positions","completeness"],backup.portfolioValueHistory));
   if(statements.length>1000)throw new Error("Restore exceeds the atomic statement limit.");
   await env.DB!.batch(statements);
   return json({restored:true,counts,message:"Portfolio restored from backup. Holdings, activity, cash, dividends and performance history have been replaced. Chat history and audit records were retained."});
  }catch(error){
   console.error("Portfolio restore failed",{reason:error instanceof Error?error.message:"unknown"});
   return json({error:"restore_failed",message:"Restore failed. The database batch is atomic, so the previous portfolio remains intact. Check the current dashboard before retrying."},500);
  }
 });
}

async function activity(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),rawLimit=Number(url.searchParams.get("limit")??"50"),limit=Number.isInteger(rawLimit)?Math.max(1,Math.min(100,rawLimit)):50;
 const tickerRaw=url.searchParams.get("ticker"),ticker=tickerRaw?.trim().toUpperCase()??null;if(ticker!==null&&!/^[A-Z0-9.^_-]{1,24}$/.test(ticker))return json({error:"invalid_ticker"},400);
 const beforeRaw=url.searchParams.get("before"),before=beforeRaw===null?null:Number(beforeRaw);if(before!==null&&(!Number.isInteger(before)||before<=0))return json({error:"invalid_cursor"},400);
 try{const conditions:string[]=[],values:unknown[]=[];if(ticker){conditions.push("ticker=?");values.push(ticker)}if(before!==null){conditions.push("id<?");values.push(before)}values.push(limit);const sql="SELECT id,ticker,side,qty,price,fee,ts,currency,usd_myr_rate FROM transactions "+(conditions.length?"WHERE "+conditions.join(" AND ")+" ":"")+"ORDER BY id DESC LIMIT ?";const result=await env.DB.prepare(sql).bind(...values).all<{id:number;ticker:string;side:"buy"|"sell";qty:number;price:number;fee:number;ts:string;currency:"USD"|"MYR"|null;usd_myr_rate:number|null}>();const transactions=result.results??[];return json({transactions,nextCursor:transactions.length===limit?transactions[transactions.length-1].id:null})}catch{return json({error:"activity_unavailable"},500)}
}
async function cashMovements(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),rawLimit=Number(url.searchParams.get("limit")??"50"),limit=Number.isInteger(rawLimit)?Math.max(1,Math.min(100,rawLimit)):50;
 const beforeRaw=url.searchParams.get("before"),before=beforeRaw===null?null:Number(beforeRaw);
 if(before!==null&&(!Number.isInteger(before)||before<=0))return json({error:"invalid_cursor"},400);
 try{
  const result=before===null
   ?await env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts FROM cash_movements ORDER BY id DESC LIMIT ?").bind(limit).all()
   :await env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts FROM cash_movements WHERE id<? ORDER BY id DESC LIMIT ?").bind(before,limit).all();
  const rows=result.results??[];
  const balances=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS balance FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";balance:number}>();
  const wallets:{USD:number;MYR:number}={USD:0,MYR:0};for(const row of balances.results??[])wallets[row.currency]=Number(row.balance)||0;
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null),combinedPower=calculateCombinedBuyingPower(wallets,fx?.rate??null,"MYR");
  return json({movements:rows,balances:balances.results??[],wallets,combinedMyr:combinedPower?.combinedMyr??null,usdMyrRate:fx?.rate??null,fxAsOf:fx?.asOf??null,nextCursor:rows.length===limit?Number((rows[rows.length-1] as {id:number}).id):null});
 }catch{return json({error:"cash_ledger_unavailable"},500)}
}
async function createCashMovement(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,currency=input.currency,type=input.type;
 const description=typeof input.description==="string"?input.description.trim():"";
 const amount=Number(input.amount);
 if(!["USD","MYR"].includes(String(currency))||!["deposit","withdrawal","dividend","interest","fee","adjustment"].includes(String(type))||!Number.isFinite(amount)||amount===0||description.length<1||description.length>120)return json({error:"invalid_cash_movement",message:"Choose a currency and movement type, enter a non-zero amount and a description up to 120 characters."},400);
 if(type!=="adjustment"&&amount<0)return json({error:"invalid_cash_amount",message:"Enter a positive amount. The movement type determines whether cash increases or decreases."},400);
 const signedAmount=type==="withdrawal"||type==="fee"?-amount:amount;
 const ticker=typeof input.ticker==="string"?input.ticker.trim().toUpperCase():"";
 const grossAmount=input.grossAmount===undefined||input.grossAmount===null||input.grossAmount===""?amount:Number(input.grossAmount);
 const taxAmount=input.taxAmount===undefined||input.taxAmount===null||input.taxAmount===""?0:Number(input.taxAmount);
 const shares=input.shares===undefined||input.shares===null||input.shares===""?null:Number(input.shares);
 const perShare=input.perShare===undefined||input.perShare===null||input.perShare===""?null:Number(input.perShare);
 const exDate=typeof input.exDate==="string"&&input.exDate?input.exDate:null;
 const payDate=typeof input.payDate==="string"&&input.payDate?input.payDate:new Date().toISOString().slice(0,10);
 const validIsoDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if(type==="dividend"&&ticker){
  if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!Number.isFinite(grossAmount)||grossAmount<0||!Number.isFinite(taxAmount)||taxAmount<0||Math.abs(grossAmount-taxAmount-amount)>0.02||
     (shares!==null&&(!Number.isFinite(shares)||shares<=0))||(perShare!==null&&(!Number.isFinite(perShare)||perShare<=0))||
     (exDate!==null&&!validIsoDate(exDate))||!validIsoDate(payDate)||payDate>new Date().toISOString().slice(0,10)){
   return json({error:"invalid_dividend",message:"For a dividend, provide a valid ticker, net amount, gross amount less tax equal to the net amount, and a pay date no later than today."},400);
  }
 }
 const referenceTicker=type==="dividend"&&ticker?ticker:null;
 const payload={currency,type,amount:signedAmount,description,referenceTicker,...(type==="dividend"?{grossAmount,taxAmount,shares,perShare,exDate,payDate}:{})};
 return auditedMutation(request,env,user.subject,"cash.movement",referenceTicker,payload,async()=>{
  try{
   const ts=new Date().toISOString();
   if(type==="dividend"&&referenceTicker){
    await env.DB!.batch([
     env.DB!.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts,actor) VALUES(?,?,?,?,?,?,?)").bind(currency,type,signedAmount,description,referenceTicker,ts,user.subject),
     env.DB!.prepare("INSERT INTO dividends(ticker,currency,gross_amount,tax_amount,net_amount,shares,per_share,ex_date,pay_date,ts,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(ticker,currency,grossAmount,taxAmount,amount,shares,perShare,exDate,payDate,ts,user.subject),
    ]);
   }else{
    await env.DB!.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts,actor) VALUES(?,?,?,?,?,?,?)").bind(currency,type,signedAmount,description,null,ts,user.subject).run();
   }
   return json({message:"Cash movement recorded.",currency,amount:signedAmount,...(referenceTicker?{ticker:referenceTicker,netDividend:amount,payDate}:{})},201);
  }catch{return json({error:"cash_movement_failed",message:"The cash movement could not be recorded."},500)}
 });
}
async function portfolioHistory(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),currency=url.searchParams.get("currency");
 if(currency!=="USD"&&currency!=="MYR")return json({error:"invalid_currency"},400);
 const rawLimit=Number(url.searchParams.get("limit")??"180"),limit=Number.isInteger(rawLimit)?Math.max(2,Math.min(365,rawLimit)):180;
 const asOfDate=new Date().toISOString().slice(0,10);
 try{
  const result=await env.DB.prepare("SELECT snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness FROM portfolio_value_history WHERE currency=? AND snapshot_date<=? ORDER BY snapshot_date DESC LIMIT ?").bind(currency,asOfDate,limit).all<{
   snapshot_date:string;recorded_at:string;total_value:number|null;invested_value:number;cash_balance:number;net_external_flow:number;position_count:number;priced_positions:number;unpriced_positions:number;completeness:"complete"|"incomplete"|"manual_data";
  }>();
  const snapshots=(result.results??[]).reverse().map(row=>({
   snapshotDate:row.snapshot_date,recordedAt:row.recorded_at,totalValue:row.total_value,investedValue:row.invested_value,
   cashBalance:row.cash_balance,netExternalFlow:row.net_external_flow,positionCount:row.position_count,
   pricedPositions:row.priced_positions,unpricedPositions:row.unpriced_positions,completeness:row.completeness,
  }));
  const enriched=enrichPortfolioValueHistory(snapshots.map(row=>({snapshotDate:row.snapshotDate,totalValue:row.totalValue,netExternalFlow:row.netExternalFlow,completeness:row.completeness})));
  const points=snapshots.map((row,index)=>({...row,cumulativeExternalFlow:enriched[index].cumulativeExternalFlow,changeExcludingExternalFlows:enriched[index].changeExcludingExternalFlows}));
  const baseline=points.find(point=>point.changeExcludingExternalFlows!==null);
  let externalFlows:{date:string;amount:number;timestamp:string}[]=[];
  if(snapshots.length>=2){
   const first=snapshots[0],last=snapshots[snapshots.length-1];
   const flowResult=await env.DB.prepare("SELECT substr(ts,1,10) AS date,ts AS timestamp,amount FROM cash_movements WHERE currency=? AND movement_type IN ('opening_balance','deposit','withdrawal','adjustment') AND ts>? AND ts<=? ORDER BY ts").bind(currency,first.recordedAt,last.recordedAt).all<{date:string;timestamp:string;amount:number}>();
   externalFlows=flowResult.results??[];
  }
  const returnSnapshots=snapshots.map(row=>({snapshotDate:row.snapshotDate,recordedAt:row.recordedAt,totalValue:row.totalValue,netExternalFlow:row.netExternalFlow,completeness:row.completeness}));
  const performance={
   twr:calculateTimeWeightedReturnV2(returnSnapshots,asOfDate),
   xirr:calculateXirrFromSnapshotsV2(returnSnapshots,externalFlows,asOfDate),
  };
  return json({currency,points,baselineDate:baseline?.snapshotDate??null,summary:points.length?{
   latestValue:points[points.length-1].totalValue,
   latestDate:points[points.length-1].snapshotDate,
   netExternalFlowSinceBaseline:points[points.length-1].cumulativeExternalFlow,
   changeExcludingExternalFlows:points[points.length-1].changeExcludingExternalFlows,
   completeness:points[points.length-1].completeness,
  }:null,performance});
 }catch{return json({error:"portfolio_history_unavailable"},500)}
}
async function dashboard(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const result:{report:ComputedReport|null}={report:null};
 try{
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{
   result.report=report;
   return "";
  });
  if(!result.report)return json({error:"dashboard_unavailable"},500);
  const usd=result.report.currencies.find(currency=>currency.currency==="USD");
  const myr=result.report.currencies.find(currency=>currency.currency==="MYR");
  let fx:{rate:number;asOf:string;source:"yahoo"|"cache";combinedMyr:number|null}|null=null;
  if(usd&&myr){
   try{
    const rate=await getUsdMyrRate(env.CACHE);
    const combined=calculateCombinedMyrDisplay(usd.totalValue,myr.totalValue,rate.rate);
    fx={rate:rate.rate,asOf:rate.asOf,source:rate.source,combinedMyr:combined?.combinedMyr??null};
   }catch{
    fx=null;
   }
  }
  return json({generatedAt:result.report.generatedAt,report:result.report,fx});
 }catch(error){
  console.error("Portfolio dashboard request failed",{reason:error instanceof Error?error.message:"unknown"});
  return json({error:"dashboard_unavailable",message:"The portfolio dashboard could not be refreshed. Please try again."},502);
 }
}

async function newsEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const wanted=new URL(request.url).searchParams.get("ticker");
 if(wanted!==null&&!/^[A-Za-z0-9.^_-]{1,24}$/.test(wanted))return json({error:"invalid_ticker"},400);
 const result:{report:ComputedReport|null}={report:null};
 try{
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{result.report=report;return ""});
  if(!result.report)return json({error:"news_unavailable"},500);
  const base=result.report;
  const scoped=wanted?{...base,positions:base.positions.filter(position=>position.portfolio.ticker.toUpperCase()===wanted.toUpperCase())}:base;
  const forceRefresh=new URL(request.url).searchParams.get("refresh")==="1";
  const keywordNews=await loadPortfolioNews(scoped,env.CACHE,fetch,new Date(),forceRefresh);const news=await classifyPortfolioNewsWithIlmu(keywordNews,scoped,env,env.DB!,fetch);
  return json({generatedAt:new Date().toISOString(),news});
 }catch(error){
  console.error("Portfolio news request failed",{reason:error instanceof Error?error.message:"unknown"});
  return json({error:"news_unavailable",message:"Headlines could not be loaded right now. Your portfolio data is unaffected."},502);
 }
}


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
async function estimateTradeFees(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>,ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 const side=p.side,quantity=Number(p.quantity),price=Number(p.price);
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!["buy","sell"].includes(String(side))||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(price)||price<=0)return json({error:"invalid_fee_request"},400);
 try{
  const holding=await env.DB.prepare("SELECT currency,asset_type FROM holdings WHERE ticker=?").bind(ticker).first<{currency:"USD"|"MYR";asset_type:string}>();
  if(!holding)return json({error:"holding_not_found",message:"Add this ticker to Holdings before recording a transaction."},404);
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const estimate=holding.asset_type==="mmf"?null:side==="buy"
   ?estimateMoomooMyBuyFees({market:holding.currency==="USD"?"US":"MY",instrument:holding.asset_type==="etf"?"etf":"equity",quantity,price,usdMyr:fx?.rate??null})
   :estimateMoomooMySellFees({market:holding.currency==="USD"?"US":"MY",instrument:holding.asset_type==="etf"?"etf":"equity",quantity,price,usdMyr:fx?.rate??null});
  const rows=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS balance FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";balance:number}>();
  const wallets:{USD:number;MYR:number}={USD:0,MYR:0};for(const row of rows.results??[])wallets[row.currency]=Number(row.balance)||0;
  const combinedPower=calculateCombinedBuyingPower(wallets,fx?.rate??null,holding.currency);
  const combinedMyr=combinedPower?.combinedMyr??null;
  const buyingPower=combinedPower?.available??null;
  return json({ticker,side,currency:holding.currency,estimate,wallets,combinedMyr,buyingPower,usdMyrRate:fx?.rate??null,fxAsOf:fx?.asOf??null,buyingPowerCurrency:holding.currency});
 }catch{return json({error:"fee_estimate_unavailable",message:"Fee or wallet estimate could not be calculated. Enter the actual broker fee manually."},502)}
}

async function opportunityLosers(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 const params=new URL(request.url).searchParams,requestedMarket=params.get("market"),forceRefresh=params.get("refresh")==="1";
 if(requestedMarket!==null&&requestedMarket!=="US"&&requestedMarket!=="MY")return json({error:"invalid_market"},400);
 const markets=requestedMarket?([requestedMarket] as const):(["US","MY"] as const);
 const yahooBudgetPerMarket=markets.length===2?6:12;
 const pipelineEnabled=env.LOSERS_PIPELINE_V2==="on";
 const results=await Promise.all(markets.map(async market=>{
  const cacheKey="market:traded-value-shortlist:"+(pipelineEnabled?"v9":"v8")+":"+market;
  if(!forceRefresh&&env.CACHE){const cached=await env.CACHE.get(cacheKey);if(cached){try{const parsed=JSON.parse(cached) as {fetchedAt:string};if(Date.now()-Date.parse(parsed.fetchedAt)<30*60*1000)return JSON.parse(cached) as any;}catch{/* refresh malformed cache */}}}
  try{
   const source=await getDailyLosers(market,env.OANOR_API_KEY);

   const selection=await selectTradedValueShortlist(source.candidates,market,{geminiApiKey:env.GEMINI_API_KEY,geminiModel:env.GEMINI_MODEL,geminiFallbacks:env.GEMINI_MODEL_FALLBACKS,ilmuApiKey:env.ILMU_API_KEY});
   if(pipelineEnabled&&env.DB){
    const providerSessionDate=(value:string|null|undefined):string|null=>{
     if(!value)return null;
     if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
     const parsed=new Date(value);if(!Number.isFinite(parsed.getTime()))return null;
     const parts=new Intl.DateTimeFormat("en-CA",{timeZone:market==="US"?"America/New_York":"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(parsed);
     const values=new Map(parts.map(part=>[part.type,part.value]));
     return values.get("year")+"-"+values.get("month")+"-"+values.get("day");
    };
    const selectedSet=new Set(selection.tickers.map(ticker=>ticker.toUpperCase()));
    const queueRows=source.candidates.filter(candidate=>!selectedSet.has(candidate.ticker.toUpperCase())).flatMap(candidate=>{
     const providerAsOf=candidate.providerAsOf??source.asOf??null,sessionDate=providerSessionDate(providerAsOf);
     if(!providerAsOf||!sessionDate)return [];
     const yahooSymbol=market==="US"?candidate.ticker:/^\d{4,6}$/.test(candidate.ticker)?candidate.ticker+".KL":candidate.yahooSymbol;
     return [{market,ticker:candidate.ticker,yahooSymbol,name:candidate.name,providerAsOf,providerSessionDate:sessionDate,
      providerPrice:candidate.price,providerChangePct:candidate.changePercent,providerVolume:candidate.volume,
      providerTradedValue:candidate.tradedValue,tradingStatus:candidate.tradingStatus??null}];
    });
    try{await enqueueLoserBaselineCandidates(env.DB,queueRows);}catch(error){console.warn("Daily Losers baseline queue enqueue failed",error instanceof Error?error.message:"unknown error");}
   }
   let marketYahooSymbolsUsed=0,marketYahooSymbolsDeferred=0;
   const benchmarkSymbol=market==="US"?"^GSPC":"^KLSE";
   let benchmarkDaily:Awaited<ReturnType<typeof getYahooDailyData>>|null=null;
   let benchmarkStatus:"disabled"|"cache"|"refreshed"|"insufficient_history"|"unavailable"|"deferred_by_budget"=pipelineEnabled?"unavailable":"disabled";
   if(pipelineEnabled){
    let benchmarkHasCache=false;
    if(env.CACHE){
     const cachedBenchmark=await env.CACHE.get("market:yahoo:daily:v5:"+benchmarkSymbol);
     if(cachedBenchmark){try{const parsed=JSON.parse(cachedBenchmark) as {symbol?:string;candles?:unknown};benchmarkHasCache=parsed.symbol===benchmarkSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed benchmark cache */}}
    }
    if(benchmarkHasCache||marketYahooSymbolsUsed<yahooBudgetPerMarket){
     if(!benchmarkHasCache)marketYahooSymbolsUsed++;
     try{
      benchmarkDaily=await getYahooDailyData(benchmarkSymbol,env.CACHE);
      benchmarkStatus=benchmarkDaily.candles.length>=60?(benchmarkHasCache?"cache":"refreshed"):"insufficient_history";
     }catch{benchmarkStatus="unavailable";}
    }else benchmarkStatus="deferred_by_budget";
   }
   const benchmarkCandles=benchmarkDaily?.candles??null;
   const assessmentInputs=new Map<string,Parameters<typeof buildLosersAssessment>[0]>();
   const selected=selection.tickers.map(ticker=>source.candidates.find(candidate=>candidate.ticker===ticker)).filter((candidate):candidate is NonNullable<typeof candidate>=>!!candidate);
   const candidates=await Promise.all(selected.map(async candidate=>{
    let yahooSymbol=candidate.yahooSymbol;
    let needsSymbolResolution=false;
    if(market==="MY"){
     if(/^\d{4,6}$/.test(candidate.ticker))yahooSymbol=candidate.ticker+".KL";
     else{
      const cachedSymbol=env.CACHE?await env.CACHE.get("market:yahoo:symbol:v1:"+candidate.ticker):null;
      if(cachedSymbol&&/^\d{4,6}\.KL$/.test(cachedSymbol))yahooSymbol=cachedSymbol;
      else needsSymbolResolution=true;
     }
    }
    let hasDailyCache=false;
    if(env.CACHE&&!needsSymbolResolution){
     const cachedDaily=await env.CACHE.get("market:yahoo:daily:v5:"+yahooSymbol);
     if(cachedDaily){try{const parsed=JSON.parse(cachedDaily) as {symbol?:string;candles?:unknown};hasDailyCache=parsed.symbol===yahooSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed cache */}}
    }
    const needsYahooNetwork=needsSymbolResolution||!hasDailyCache;
    if(needsYahooNetwork&&marketYahooSymbolsUsed>=yahooBudgetPerMarket){
     marketYahooSymbolsDeferred++;
     const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
     const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
     const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
     const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
     const tickRatioStatus=market!=="MY"?"not_applicable":tickToPriceRatioPct===null?"unavailable":tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?"pass":"fail";
     const deferredReasons=market==="MY"?[
      ...(candidate.tradedValue===null||candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue?["today traded value below RM100,000"]:[]),
      ...(tickToPriceRatioPct===null?["Bursa tick-to-price ratio unavailable"]:tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?["tick-to-price ratio exceeds 1.5%"]:[]),
      ...(suspensionBlocked?["security is explicitly marked "+suspensionStatus+" by provider"]:[]),
      ...(suspensionUnknown?["provider did not report trading status and no positive current-volume evidence is available"]:[])
     ]:[];
     const immediateFailure=market==="MY"&&((candidate.tradedValue??0)<BURSA_LIQUIDITY_RULES.todayTradedValue||(tickToPriceRatioPct!==null&&tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct)||suspensionBlocked);
     return {...candidate,yahooSymbol,providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus,avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:immediateFailure?"illiquid" as const:"insufficient_data" as const,tickToPriceRatioPct,tickRatioStatus,liquidityReasons:[...deferredReasons,"Yahoo history deferred by the per-market request budget; refresh this market to continue"],historyStatus:"deferred_by_budget" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,dataProviderSessionDate:null,dataYahooSessionDate:null,liquidityDataAsOf:null,losersV2:null};
    }
    if(needsYahooNetwork)marketYahooSymbolsUsed++;
    if(needsSymbolResolution){
     try{
      const resolved=await resolveBursaYahooSymbol(candidate.ticker,candidate.name,env.CACHE);
      if(!resolved)return {...candidate,yahooSymbol:"",providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",symbolResolutionError:"Yahoo Finance symbol could not be matched to this Bursa company.",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo Finance symbol could not be matched"],historyStatus:"symbol_unresolved" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,dataProviderSessionDate:null,dataYahooSessionDate:null,losersV2:null};
      yahooSymbol=resolved;
     }catch(error){return {...candidate,yahooSymbol:"",providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",symbolResolutionError:error instanceof Error?error.message:"Yahoo Finance symbol lookup failed.",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo Finance symbol lookup failed"],historyStatus:"symbol_unresolved" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,losersV2:null};}
    }
    try{
     const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
     const liquidity=calculateLiquidityMetrics(daily.candles);
     const liquidityDataAsOf=daily.candles.length?yahooCandleDate(daily.candles[daily.candles.length-1].timestamp,daily.exchangeTimezone):null;
     const providerAsOf=candidate.providerAsOf??(market==="MY"?source.asOf:null);
     const freshness=evaluateDataFreshness(providerAsOf,liquidityDataAsOf,daily.exchangeTimezone);
     const freshnessReasons=freshness.status==="stale"?["Yahoo session date "+freshness.latestSessionDate+" does not match provider session date "+freshness.providerSessionDate]:freshness.status==="unavailable"?["Provider timestamp or latest Yahoo session date unavailable"]:[];
     const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
     const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
     const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
     const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
     const tickRatioStatus=market!=="MY"?"not_applicable":tickToPriceRatioPct===null?"unavailable":tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?"pass":"fail";
     const liquidityReasons=market==="MY"?[
      ...(liquidity.tradingSessions20d<BURSA_LIQUIDITY_RULES.lookbackSessions?["fewer than 20 Yahoo trading sessions available"]:[]),
      ...(liquidity.avgDailyTradedValue20d===null?["20-session average traded value unavailable"]:liquidity.avgDailyTradedValue20d<BURSA_LIQUIDITY_RULES.averageDailyTradedValue20d?["20-session average traded value below RM300,000"]:[]),
      ...(liquidity.activeTradingDays20d<BURSA_LIQUIDITY_RULES.minimumActiveDays?["fewer than 15 active sessions in the last 20"]:[]),
      ...(candidate.tradedValue===null?["today traded value unavailable"]:candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue?["today traded value below RM100,000"]:[]),
      ...(tickToPriceRatioPct===null?["Bursa tick-to-price ratio unavailable"]:tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?["tick-to-price ratio exceeds 1.5%"]:[]),
      ...(suspensionBlocked?["security is explicitly marked "+suspensionStatus+" by provider"]:[]),
      ...(suspensionUnknown?["provider did not report trading status and no positive current-volume evidence is available"]:[]),
      ...freshnessReasons
     ]:[
      ...(candidate.price<US_LIQUIDITY_RULES.minimumPrice?["price below USD5"]:[]),
      ...(daily.candles.length<US_LIQUIDITY_RULES.minimumCandles?["fewer than 60 daily bars available"]:[]),
      ...(liquidity.tradingSessions20d<US_LIQUIDITY_RULES.lookbackSessions?["fewer than 20 Yahoo trading sessions available"]:[]),
      ...(liquidity.avgDailyTradedValue20d===null?["20-session average traded value unavailable"]:liquidity.avgDailyTradedValue20d<US_LIQUIDITY_RULES.averageDailyTradedValue20d?["20-session average daily traded value below USD5,000,000"]:[]),
      ...(liquidity.activeTradingDays20d<US_LIQUIDITY_RULES.minimumActiveDays?["fewer than 15 active sessions in the last 20"]:[]),
      ...freshnessReasons
     ];
     const hardLiquidityFailure=market==="MY"&&(liquidity.liquidityStatus==="illiquid"||(candidate.tradedValue??0)<BURSA_LIQUIDITY_RULES.todayTradedValue||(tickToPriceRatioPct!==null&&tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct)||suspensionBlocked);
     const usHardFailure=market==="US"&&(candidate.price<US_LIQUIDITY_RULES.minimumPrice||(liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d<US_LIQUIDITY_RULES.minimumActiveDays)||(liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d<US_LIQUIDITY_RULES.averageDailyTradedValue20d));
     const usInsufficient=market==="US"&&(daily.candles.length<US_LIQUIDITY_RULES.minimumCandles||liquidity.tradingSessions20d<US_LIQUIDITY_RULES.lookbackSessions||liquidity.avgDailyTradedValue20d===null||freshness.status!=="pass");
     const liquidityStatus=market==="MY"?(hardLiquidityFailure?"illiquid":freshness.status!=="pass"||tickToPriceRatioPct===null||suspensionUnknown?"insufficient_data":liquidity.liquidityStatus):usHardFailure?"illiquid":usInsufficient?"insufficient_data":"liquid";
     const previousRegimeInput=pipelineEnabled&&env.DB&&freshness.latestSessionDate
      ?await getPreviousLoserRegimeInput(env.DB,market,candidate.ticker,freshness.latestSessionDate).catch(()=>null)
      :null;
     const assessmentInput:Parameters<typeof buildLosersAssessment>[0]={market,candles:daily.candles,benchmarkCandles,exchangeName:daily.exchangeName??null,fullExchangeName:daily.fullExchangeName??null,liquidityPassed:liquidityStatus==="liquid",materialNegativeNews:null,previousRegimeInput};
     if(pipelineEnabled)assessmentInputs.set(candidate.ticker,assessmentInput);
     const losersV2=pipelineEnabled?buildLosersAssessment(assessmentInput):null;
     return {...candidate,yahooSymbol,providerAsOf,suspensionStatus,...liquidity,liquidityStatus,tickToPriceRatioPct,tickRatioStatus,liquidityReasons,historyStatus:"loaded" as const,dataFreshnessStatus:freshness.status,dataSkewSessions:freshness.sessionSkew,dataProviderSessionDate:freshness.providerSessionDate,dataYahooSessionDate:freshness.latestSessionDate,liquidityDataAsOf,losersV2};
    }catch(error){
     return {...candidate,yahooSymbol,providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo daily volume history unavailable"],historyStatus:"error" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,liquidityError:error instanceof Error?error.message:"Yahoo daily volume history unavailable.",losersV2:null};
    }
   }));
   let newsBatch:Awaited<ReturnType<typeof loadLoserNews>>|null=null;
   if(pipelineEnabled){
    const newsCandidates=candidates.filter(candidate=>candidate.liquidityStatus==="liquid"&&candidate.losersV2&&["gap_event","capitulation","drift_selloff"].includes(candidate.losersV2.drop.dropCause));
    try{
     newsBatch=await loadLoserNews(newsCandidates.map(candidate=>({
      ticker:candidate.ticker,name:candidate.name??candidate.ticker,market,
      dropCause:candidate.losersV2!.drop.dropCause,residualZ:candidate.losersV2!.drop.residualZ,
     })),env.CACHE);
    }catch{newsBatch=null;}
   }
   const newsByTicker=new Map<string,NonNullable<typeof newsBatch>["assessments"][number]>();
   for(const item of newsBatch?.assessments??[])newsByTicker.set(item.ticker,item);
   const enrichedCandidates=candidates.map(candidate=>{
    const assessmentInput=assessmentInputs.get(candidate.ticker);
    if(!pipelineEnabled||!assessmentInput||!candidate.losersV2)return candidate;
    const cause=candidate.losersV2.drop.dropCause;
    const news=newsByTicker.get(candidate.ticker);
    const materialNegativeNews=cause==="market_wide"?false:news?.materialNegative??null;
    const assessment=buildLosersAssessment({
     ...assessmentInput,materialNegativeNews,
     earningsEvent:news?.earningsRelated??false,
     unexplainedGap:news?.unexplainedGap??false,
    });
    return {...candidate,losersV2:{
     ...assessment,
     news:news?{
      status:news.status,materialNegative:news.materialNegative,earningsRelated:news.earningsRelated,
      unexplainedGap:news.unexplainedGap,requiredWaitSessions:news.requiredWaitSessions,
      articles:news.articles.slice(0,3).map(article=>({title:article.title,source:article.source,freshness:article.freshness})),
     }:{status:cause==="market_wide"?"not_required":"not_checked",materialNegative:null,earningsRelated:false,unexplainedGap:false,requiredWaitSessions:0,articles:[]},
    }};
   });
   let journalRowsUpserted=0,baselineJournalRows=0,journalWriteStatus=pipelineEnabled?"database_not_configured":"disabled";
   let watchlistRowsUpserted=0,watchlistWriteStatus=pipelineEnabled?"database_not_configured":"disabled";
   let activeWatchlist:Awaited<ReturnType<typeof listActiveLoserWatchlist>>=[];
   if(pipelineEnabled&&env.DB){
    const journalRows:Parameters<typeof upsertLoserJournal>[1]=[];
    const journalKeys=new Set<string>();
    for(const candidate of enrichedCandidates){
     const v2=candidate.losersV2;
     const assessmentInput=assessmentInputs.get(candidate.ticker);
     if(candidate.liquidityStatus!=="liquid"||!v2||!candidate.yahooSymbol||!candidate.dataYahooSessionDate||!assessmentInput)continue;
     const latest=assessmentInput.candles[assessmentInput.candles.length-1];
     if(!latest||!Number.isFinite(latest.close)||latest.close<=0)continue;
     journalRows.push({
      market,ticker:candidate.ticker,yahooSymbol:candidate.yahooSymbol,asOfDate:candidate.dataYahooSessionDate,
      losersVerdict:v2.plan.losersVerdict,dropCause:v2.drop.dropCause,retDay:v2.drop.retDay,
      gapPct:v2.drop.gapPct,relVolume:v2.drop.relVolume,residualZ:v2.drop.residualZ,
      stabilisationCount:v2.trend.stabilisationCount,trendContext:v2.trend.trendContext,
      close:latest.close,stop:v2.plan.stopLoss,tp1:v2.plan.target,atr:v2.trend.atr14,
      features:{shortlisted:true,hardFiltersPassed:true,source:"provider_ranked_decliner",liquidityStatus:candidate.liquidityStatus,
       benchmarkStatus:benchmarkStatus,benchmarkAvailable:v2.drop.benchmarkAvailable,regime:v2.regime,regimeEvidence:v2.regimeEvidence,
       regimeCandidate:v2.regimeCandidate,relativeStrength60:v2.relativeStrength60,highVol:v2.highVol,volatilitySizeFactor:v2.plan.volatilitySizeFactor,
       newsStatus:(v2 as typeof v2 & {news?:{status?:string}}).news?.status??"not_checked",
       planReasons:v2.plan.reasons},
     });
     journalKeys.add(candidate.ticker);
    }
    if(env.CACHE){
     const selectedTickers=new Set(selected.map(candidate=>candidate.ticker));
     for(const candidate of source.candidates.filter(candidate=>!selectedTickers.has(candidate.ticker))){
      if(selectedTickers.has(candidate.ticker)||journalKeys.has(candidate.ticker))continue;
      const rawCandidate=candidate as typeof candidate & {yahooSymbol?:string};
      const yahooSymbol=market==="US"?candidate.ticker:rawCandidate.yahooSymbol??(candidate.ticker.endsWith(".KL")?candidate.ticker:/^\d{4,6}$/.test(candidate.ticker)?candidate.ticker+".KL":null);
      if(!yahooSymbol)continue;
      const cached=await env.CACHE.get("market:yahoo:daily:v5:"+yahooSymbol);
      if(!cached)continue;
      let daily:Awaited<ReturnType<typeof getYahooDailyData>>;
      try{daily=JSON.parse(cached) as Awaited<ReturnType<typeof getYahooDailyData>>;}catch{continue;}
      if(daily.symbol!==yahooSymbol||!Array.isArray(daily.candles)||daily.candles.length<60)continue;
      const latest=daily.candles[daily.candles.length-1];
      if(!latest||!Number.isFinite(latest.close)||latest.close<=0)continue;
      const liquidity=calculateLiquidityMetrics(daily.candles);
      const providerAsOf=candidate.providerAsOf??(market==="MY"?source.asOf:null);
      const yahooAsOf=yahooCandleDate(latest.timestamp,daily.exchangeTimezone);
      const freshness=evaluateDataFreshness(providerAsOf,yahooAsOf,daily.exchangeTimezone);
      const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
      const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
      const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
      const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
      const hardPass=market==="US"
       ?candidate.price>=US_LIQUIDITY_RULES.minimumPrice&&daily.candles.length>=US_LIQUIDITY_RULES.minimumCandles&&liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d>=US_LIQUIDITY_RULES.minimumActiveDays&&liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d>=US_LIQUIDITY_RULES.averageDailyTradedValue20d&&freshness.status==="pass"
       :liquidity.liquidityStatus==="liquid"&&freshness.status==="pass"&&
        (candidate.tradedValue??0)>=BURSA_LIQUIDITY_RULES.todayTradedValue&&
        tickToPriceRatioPct!==null&&tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct&&
        !suspensionBlocked&&!suspensionUnknown;
      if(!hardPass||!freshness.latestSessionDate)continue;
      const drop=classifyDropCause(daily.candles,benchmarkCandles);
      const trend=assessLoserTrendAndStabilisation(daily.candles,drop.dropCause);
      journalRows.push({
       market,ticker:candidate.ticker,yahooSymbol,asOfDate:freshness.latestSessionDate,
       losersVerdict:"watch_only",dropCause:drop.dropCause,retDay:drop.retDay,gapPct:drop.gapPct,
       relVolume:drop.relVolume,residualZ:drop.residualZ,stabilisationCount:trend.stabilisationCount,
       trendContext:trend.trendContext,close:latest.close,stop:null,tp1:null,atr:trend.atr14,
       features:{shortlisted:false,baselineOnly:true,hardFiltersPassed:true,source:"provider_ranked_decliner",
        poolScope:"all-provider-decliners-with-valid-cached-history",avgDailyTradedValue20d:liquidity.avgDailyTradedValue20d,
        tradingSessions20d:liquidity.tradingSessions20d,activeTradingDays20d:liquidity.activeTradingDays20d,
        dataFreshnessStatus:freshness.status,benchmarkAvailable:drop.benchmarkAvailable},
      });
      journalKeys.add(candidate.ticker);
     }
    }
    baselineJournalRows=journalRows.filter(row=>(row.features as Record<string,unknown>).baselineOnly===true).length;
    try{journalRowsUpserted=await upsertLoserJournal(env.DB,journalRows);journalWriteStatus="saved";}
    catch(error){journalWriteStatus="unavailable";console.warn("Daily Losers journal write failed",error instanceof Error?error.message:"unknown error");}
    const watchlistItems=enrichedCandidates.flatMap(candidate=>{
     if(candidate.liquidityStatus!=="liquid"||!candidate.losersV2||candidate.losersV2.plan.losersVerdict!=="watch_trigger_pending"||candidate.losersV2.plan.trigger===null||!("dataYahooSessionDate" in candidate)||typeof candidate.dataYahooSessionDate!=="string")return [];
     return [{market,ticker:candidate.ticker,addedDate:candidate.dataYahooSessionDate,triggerLevel:candidate.losersV2.plan.trigger,
      triggerText:candidate.losersV2.plan.triggerText,lastVerdict:candidate.losersV2.plan.losersVerdict}];
    });
    try{
     watchlistRowsUpserted=await upsertLoserWatchlist(env.DB,watchlistItems);
     for(const candidate of enrichedCandidates)if(candidate.losersV2?.plan.losersVerdict==="candidate_stabilising")await markLoserWatchlistTriggered(env.DB,market,candidate.ticker);
     activeWatchlist=await listActiveLoserWatchlist(env.DB,malaysiaDate(Date.now()),market);
     watchlistWriteStatus="saved";
    }catch(error){watchlistWriteStatus="unavailable";console.warn("Daily Losers watchlist write failed",error instanceof Error?error.message:"unknown error");}
   }
   const benchmarkAsOf=benchmarkDaily?.candles.length?yahooCandleDate(benchmarkDaily.candles[benchmarkDaily.candles.length-1].timestamp,benchmarkDaily.exchangeTimezone):null;
   return {...source,candidates:enrichedCandidates,losersV2Enabled:pipelineEnabled,losersV2Authoritative:pipelineEnabled,journal:{status:journalWriteStatus,rowsUpserted:journalRowsUpserted,baselineRows:baselineJournalRows},watchlist:{status:watchlistWriteStatus,active:activeWatchlist,upserted:watchlistRowsUpserted},
    benchmark:pipelineEnabled?{symbol:benchmarkSymbol,status:benchmarkStatus,asOf:benchmarkAsOf}:null,
    newsBudget:newsBatch?{requested:newsBatch.requested,checked:newsBatch.checked,skippedMarketWide:newsBatch.skippedMarketWide,providerCallsPerTickerMax:newsBatch.providerCallsPerTickerMax}:null,
    historyBudget:{limit:yahooBudgetPerMarket,used:marketYahooSymbolsUsed,deferred:marketYahooSymbolsDeferred,scope:"per-request"},
    selection:{method:selection.provider??"deterministic_traded_value",provider:selection.provider??null,model:selection.model??null,reason:selection.reason??"Ranked by verified traded value (close × volume).",poolSize:selection.candidateCount,eligibleCount:selection.eligibleCount,selectedCount:selected.length}};
  }catch(error){return {market,source:market==="US"?"Yahoo Finance Day Losers":"Oanor Bursa Malaysia Screener",fetchedAt:new Date().toISOString(),asOf:null,candidates:[],error:error instanceof Error?error.message:"Provider unavailable"};}
 }));
 const payload={fetchedAt:new Date().toISOString(),selectionBasis:"Deterministic highest traded value among eligible declining ordinary shares (close × volume).",markets:results};
 if(env.CACHE)for(const result of results)if(!result.error&&(!pipelineEnabled||!env.DB||("journal" in result&&result.journal.status==="saved"&&result.watchlist.status==="saved")))await env.CACHE.put("market:traded-value-shortlist:"+(pipelineEnabled?"v9":"v8")+":"+result.market,JSON.stringify(result),{expirationTtl:1800});return json(payload);
}

async function planLosersBasketEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||JSON.stringify(body).length>8000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const totalBudget=Number(p.totalBudget),budgetCurrency=p.budgetCurrency;
 const maxNames=p.maxNames===undefined?3:Number(p.maxNames);
 const perNameCapPct=p.perNameCapPct===undefined?25:Number(p.perNameCapPct);
 const tickers=Array.isArray(p.tickers)?p.tickers:[];
 if(!Number.isFinite(totalBudget)||totalBudget<=0||totalBudget>100000000||
    (budgetCurrency!=="USD"&&budgetCurrency!=="MYR")||
    !Number.isInteger(maxNames)||maxNames<1||maxNames>10||
    !Number.isFinite(perNameCapPct)||perNameCapPct<=0||perNameCapPct>100||
    tickers.length<1||tickers.length>20||
    !tickers.every(item=>!!item&&typeof item==="object"&&
      ((item as Record<string,unknown>).market==="US"||(item as Record<string,unknown>).market==="MY")&&
      typeof (item as Record<string,unknown>).ticker==="string"&&
      /^[A-Z0-9.^_-]{1,24}$/.test(((item as Record<string,unknown>).ticker as string).trim().toUpperCase()))){
  return json({error:"invalid_basket_request"},400);
 }
 const selected=[...new Map(tickers.map(item=>{
  const row=item as {market:"US"|"MY";ticker:string};return [row.market+":"+row.ticker.trim().toUpperCase(),{market:row.market,ticker:row.ticker.trim().toUpperCase()}] as const;
 })).values()];
 try{
  const asOfDate=malaysiaDate(Date.now());
  const expectedByMarket=new Map<"US"|"MY",string|null>();
  for(const market of ["US","MY"] as const)expectedByMarket.set(market,expectedCompletedSessionDate(market,asOfDate));
  const conditions=selected.map(()=>"(market=? AND ticker=? AND as_of_date=?)").join(" OR ");
  const binds:unknown[]=[];
  for(const row of selected){
   const expected=expectedByMarket.get(row.market);
   if(!expected)return json({error:"market_session_unavailable"},422);
   binds.push(row.market,row.ticker,expected);
  }
  const journal=await env.DB.prepare("SELECT market,ticker,yahoo_symbol,as_of_date,losers_verdict,drop_cause,stabilisation_count,close,stop,tp1,features_json FROM loser_candidate_journal WHERE ("+conditions+") AND losers_verdict='candidate_stabilising' AND in_pool=1")
   .bind(...binds).all<{market:"US"|"MY";ticker:string;yahoo_symbol:string;as_of_date:string;losers_verdict:string;drop_cause:string|null;stabilisation_count:number|null;close:number;stop:number|null;tp1:number|null;features_json:string}>();
  const journalByKey=new Map((journal.results??[]).map(row=>[row.market+":"+row.ticker,row]));
  const configRows=await env.DB.prepare("SELECT ticker,lot_size,sector FROM instrument_config").all<{ticker:string;lot_size:number|null;sector:string|null}>();
  const configByTicker=new Map((configRows.results??[]).map(row=>[row.ticker.toUpperCase(),row]));
  const holdings=await env.DB.prepare(`SELECT h.ticker,h.currency,h.qty,h.asset_type,h.manual_price,
    m.as_of_date,m.close_price,m.stop_loss,t.trailing_stop,t.trailing_stop_v2
    FROM holdings h LEFT JOIN position_monitoring_history m ON m.ticker=h.ticker
     AND m.as_of_date=(SELECT MAX(m2.as_of_date) FROM position_monitoring_history m2 WHERE m2.ticker=h.ticker)
    LEFT JOIN position_trailing_state t ON t.ticker=h.ticker
    ORDER BY h.ticker`)
   .all<{ticker:string;currency:"USD"|"MYR";qty:number;asset_type:string;manual_price:number|null;as_of_date:string|null;close_price:number|null;stop_loss:number|null;trailing_stop:number|null;trailing_stop_v2:number|null}>();
  const cashRows=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS amount FROM cash_movements GROUP BY currency")
   .all<{currency:"USD"|"MYR";amount:number}>();
  const cashByCurrency:{USD:number;MYR:number}={USD:0,MYR:0};
  for(const row of cashRows.results??[])cashByCurrency[row.currency]=Number(row.amount);
  if(!Number.isFinite(cashByCurrency.USD)||cashByCurrency.USD<0||!Number.isFinite(cashByCurrency.MYR)||cashByCurrency.MYR<0){
   return json({error:"cash_valuation_incomplete",message:"Native cash wallets must be complete and non-negative before basket sizing."},422);
  }
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  if(!fx?.rate||!fx.asOf){
   return json({error:"fx_unavailable",message:"A fresh validated USD/MYR rate is required for combined basket limits."},422);
  }
  const latestExpectedByMarket=new Map<"US"|"MY",string|null>([
   ["US",expectedCompletedSessionDate("US",asOfDate)],["MY",expectedCompletedSessionDate("MY",asOfDate)],
  ]);
  const existingByTicker=new Map<string,number>();
  let combinedNavMyr=0,currentStopExposureMyr=0;
  const portfolioDates:string[]=[];
  for(const holding of holdings.results??[]){
   if(!Number.isFinite(holding.qty)||holding.qty<0)return json({error:"portfolio_valuation_incomplete"},422);
   if(holding.qty===0)continue;
   let price:number|null=null;
   if(holding.asset_type==="mmf"){
    price=holding.manual_price;
   }else{
    const market=holding.currency==="MYR"?"MY":"US";
    const effectiveStop=Math.max(holding.stop_loss??0,holding.trailing_stop??0,holding.trailing_stop_v2??0);
    if(!holding.as_of_date||holding.as_of_date!==latestExpectedByMarket.get(market)||!Number.isFinite(holding.close_price)||holding.close_price===null||
       !Number.isFinite(effectiveStop)||effectiveStop<=0){
     return json({error:"portfolio_valuation_incomplete",message:"Fresh dated close and effective stop evidence are required for every existing equity before basket sizing."},422);
    }
    price=holding.close_price;
    if(price<=effectiveStop)return json({error:"existing_stop_breach",message:"An existing holding is at or below its effective trailing stop. Review that position before adding basket risk."},422);
    const exposure=(price-effectiveStop)*holding.qty*(holding.currency==="USD"?fx.rate:1);
    currentStopExposureMyr+=exposure;
    portfolioDates.push(holding.as_of_date);
   }
   if(price===null||!Number.isFinite(price)||price<=0)return json({error:"portfolio_valuation_incomplete",message:"A positive current valuation is required for every existing holding."},422);
   const marketValue=holding.qty*price;
   const marketValueMyr=marketValue*(holding.currency==="USD"?fx.rate:1);
   combinedNavMyr+=marketValueMyr;
   existingByTicker.set(holding.ticker,marketValueMyr);
  }
  combinedNavMyr+=cashByCurrency.MYR+cashByCurrency.USD*fx.rate;
  if(!Number.isFinite(combinedNavMyr)||combinedNavMyr<=0)return json({error:"portfolio_valuation_incomplete",message:"Combined portfolio NAV must be positive and fully valued."},422);
  const portfolioAsOf=portfolioDates.sort().at(-1)??asOfDate;
  const candidates:Parameters<typeof planLosersBasket>[0]["candidates"]=[];
  const missing:string[]=[];
  for(const selectedRow of selected){
   const row=journalByKey.get(selectedRow.market+":"+selectedRow.ticker);
   if(!row){missing.push(selectedRow.market+":"+selectedRow.ticker);continue;}
   if(row.stop===null||row.tp1===null||!Number.isFinite(row.stop)||!Number.isFinite(row.tp1)||row.stop<=0||row.stop>=row.close||row.tp1<=row.close){
    missing.push(selectedRow.market+":"+selectedRow.ticker);continue;
   }
   let features:Record<string,unknown>={};
   try{const parsed=JSON.parse(row.features_json);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))features=parsed as Record<string,unknown>;}catch{/* invalid journal features are excluded */}
   const config=configByTicker.get(row.ticker);
   const currency=selectedRow.market==="US"?"USD" as const:"MYR" as const;
   const lotSize=config?.lot_size??(currency==="MYR"?100:1);
   const sector=typeof config?.sector==="string"&&config.sector.trim()?config.sector.trim().toLowerCase():"unknown";
   const triggerResult=await env.DB.prepare("SELECT trigger_level FROM loser_watchlist WHERE market=? AND ticker=?").bind(row.market,row.ticker).first<{trigger_level:number|null}>();
   const trigger=triggerResult?.trigger_level;
   if(typeof trigger!=="number"||!Number.isFinite(trigger)||trigger<=row.stop||trigger>=row.tp1){
    missing.push(selectedRow.market+":"+selectedRow.ticker);continue;
   }
   const riskReward=(row.tp1-trigger)/(trigger-row.stop);
   const relativeStrength=typeof features.relativeStrength60==="number"&&Number.isFinite(features.relativeStrength60)?features.relativeStrength60:0;
   const highVol=features.highVol===true||features.regime==="TREND_DOWN"||row.drop_cause==="capitulation";
   const confidenceFactor=typeof features.volatilitySizeFactor==="number"&&features.volatilitySizeFactor>0&&features.volatilitySizeFactor<=1
    ?features.volatilitySizeFactor:highVol?0.5:1;
   const stabilisation=Number.isInteger(row.stabilisation_count)?row.stabilisation_count??0:0;
   const researchScore=stabilisation*20+Math.min(5,Math.max(0,riskReward))*10+Math.max(-10,Math.min(10,relativeStrength))*2-(highVol?5:0);
   candidates.push({
    ticker:row.ticker,verdict:row.losers_verdict,researchScore,currency,price:row.close,stopLoss:row.stop,
    lotSize,cluster:sector,confidenceFactor,existingValueMyr:existingByTicker.get(row.ticker)??0,
   });
  }
  if(!candidates.length)return json({error:"no_current_candidates",message:"No selected name has a current-session candidate verdict with complete trigger, stop and target evidence.",excludedTickers:missing},422);
  const plan=planLosersBasket({
   candidates,totalBudget,budgetCurrency,cashByCurrency,combinedNavMyr,
   usdMyrRate:fx.rate,fxAsOf:fx.asOf,currentStopExposureMyr,maxNames,perNameCapPct,
  });
  return json({asOfDate,portfolioAsOf,fxAsOf:fx.asOf,selectedCount:selected.length,
   eligibleCount:candidates.length,excludedForMissingEvidence:missing,plan},plan.status==="ready"?200:422);
 }catch(error){
  console.error("Daily Losers basket planning failed",error instanceof Error?error.message:"unknown error");
  return json({error:"basket_planning_unavailable"},502);
 }
}

async function runLoserBaselineResearchNow(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 if(env.LOSERS_PIPELINE_V2!=="on")return json({error:"research_mode_disabled",message:"Daily Losers v2 research is disabled."},409);
 try{
  const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loser_baseline_queue'").first<{name:string}>();
  if(!table)return json({error:"baseline_queue_migration_required",migration:"0014_loser_baseline_queue.sql"},503);
  const columns=await env.DB.prepare("PRAGMA table_info(loser_baseline_queue)").all<{name:string}>();
  const present=new Set((columns.results??[]).map(column=>column.name));
  const required=["id","market","ticker","yahoo_symbol","provider_session_date","provider_price","status","attempts"];
  const missing=required.filter(column=>!present.has(column));
  if(missing.length)return json({error:"baseline_queue_schema_incomplete",missingColumns:missing},503);
 }catch(error){
  console.error("Manual Daily Losers queue preflight failed",error instanceof Error?error.message:"unknown error");
  return json({error:"baseline_queue_unavailable"},503);
 }
 let body:unknown={};try{const raw=await request.text();if(raw.length>1000)return json({error:"invalid_request"},400);if(raw.trim())body=JSON.parse(raw);}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const requested=(body as Record<string,unknown>).maxCandidates;
 const batchSize=normalizeLoserBaselineBatchSize(requested===undefined?10:Number(requested));
 if(requested!==undefined&&(!Number.isInteger(Number(requested))||Number(requested)<1||Number(requested)>2))return json({error:"invalid_batch_size",message:"maxCandidates must be an integer from 1 to 2 while Worker CPU limits are enforced."},400);
 try{
  const result=await runLoserResearchBackfill(env,Date.now(),{baselineQueueOnly:true,baselineQueueBatchSize:batchSize});
  if(result.status!=="complete")return json({status:result.status,error:"baseline_research_not_completed",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,result},503);
  return json({...result,status:"complete",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,requestedBatchSize:batchSize,
   note:"Manual baseline-only research run. Existing original-session checks, hard liquidity gates, Yahoo symbol budget and retry limit remain enforced. No holdings, cash or trades are changed."});
 }catch(error){
  console.error("Manual Daily Losers baseline research failed",error instanceof Error?error.message:"unknown error");
  return json({status:"error",error:"baseline_research_failed",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true},502);
 }
}

async function loserBaselineQueueStatus(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 try{
  const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loser_baseline_queue'").first<{name:string}>();
  if(!table)return json({status:"migration_required",workerVersion:env.APP_VERSION??"unversioned",checkedAt:new Date().toISOString(),
   migration:"0015_loser_baseline_retry_cooldown.sql",queue:{tableExists:false,total:0,pending:0,processed:0,rejected:0,exhaustedPending:0,maxAttempts:0,oldestPendingAt:null},
   note:"The baseline validation queue table is not present in this D1 database. Apply migration 0015 before the queue can operate."},503);
  const columns=await env.DB.prepare("PRAGMA table_info(loser_baseline_queue)").all<{name:string}>();
  const present=new Set((columns.results??[]).map(column=>column.name));
  const required=["id","market","ticker","provider_session_date","status","attempts","created_at","updated_at","last_error","next_attempt_at"];
  const missingColumns=required.filter(column=>!present.has(column));
  if(missingColumns.length)return json({status:"schema_incomplete",workerVersion:env.APP_VERSION??"unversioned",checkedAt:new Date().toISOString(),
   migration:"0015_loser_baseline_retry_cooldown.sql",queue:{tableExists:true,missingColumns}},503);
  const checkedAt=new Date().toISOString();
  const counts=await env.DB.prepare(`SELECT COUNT(*) AS total,
   COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END),0) AS pending,
   COALESCE(SUM(CASE WHEN status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?) THEN 1 ELSE 0 END),0) AS eligible_pending,
   COALESCE(SUM(CASE WHEN status='processed' THEN 1 ELSE 0 END),0) AS processed,
   COALESCE(SUM(CASE WHEN status='rejected' THEN 1 ELSE 0 END),0) AS rejected,
   COALESCE(SUM(CASE WHEN status='pending' AND attempts>=5 THEN 1 ELSE 0 END),0) AS exhausted_pending,
   COALESCE(MAX(attempts),0) AS max_attempts,
   MIN(CASE WHEN status='pending' THEN created_at END) AS oldest_pending_at,
   MIN(CASE WHEN status='pending' AND next_attempt_at>? THEN next_attempt_at END) AS next_retry_at
   FROM loser_baseline_queue`).bind(checkedAt,checkedAt).first<{total:number;pending:number;eligible_pending:number;processed:number;rejected:number;exhausted_pending:number;max_attempts:number;oldest_pending_at:string|null;next_retry_at:string|null}>();
  const rejectedRows=await env.DB.prepare("SELECT market,attempts,last_error FROM loser_baseline_queue WHERE status='rejected'").all<{market:"US"|"MY";attempts:number;last_error:string|null}>();
  const rejectionDiagnostics=summariseLoserBaselineRejections(rejectedRows.results??[]);
  if(!counts)throw new Error("Queue aggregate returned no result.");
  return json({status:"ready",workerVersion:env.APP_VERSION??"unversioned",checkedAt,
   mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,migration:"0015_loser_baseline_retry_cooldown.sql",
   queue:{tableExists:true,total:Number(counts.total)||0,pending:Number(counts.pending)||0,eligiblePending:Number(counts.eligible_pending)||0,processed:Number(counts.processed)||0,
    rejected:Number(counts.rejected)||0,exhaustedPending:Number(counts.exhausted_pending)||0,maxAttempts:Number(counts.max_attempts)||0,
    oldestPendingAt:counts.oldest_pending_at??null,nextRetryAt:counts.next_retry_at??null},
   rejectionDiagnostics,
   processing:{maxCandidatesPerScheduledRun:2,cron:"30 9 * * 1-5",retryLimit:5,missingCandleCooldownHours:24,providerRetryCooldownHours:6},
   note:"Counts only. No ticker-level queue data or provider payloads are exposed."});
 }catch(error){
  console.error("Daily Losers baseline queue status unavailable",{reason:error instanceof Error?error.message:"unknown"});
  return json({status:"unavailable",error:"baseline_queue_status_unavailable",workerVersion:env.APP_VERSION??"unversioned"},503);
 }
}

async function losersEvaluation(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 try{
  const result=await env.DB.prepare(`SELECT j.market,j.losers_verdict,j.drop_cause,j.close,j.stop,j.features_json,
    o.horizon_days,o.fwd_excess_vs_benchmark_pct,o.mae_pct,o.stop_hit
    FROM loser_outcome o JOIN loser_candidate_journal j ON j.id=o.journal_id
    WHERE j.in_pool=1 AND o.horizon_days IN (5,10,20)
    ORDER BY j.as_of_date DESC,j.market,j.ticker,o.horizon_days LIMIT 20000`)
   .all<{market:"US"|"MY";losers_verdict:string;drop_cause:string|null;close:number;stop:number|null;features_json:string;horizon_days:5|10|20;fwd_excess_vs_benchmark_pct:number|null;mae_pct:number|null;stop_hit:number|null}>();
  const rows=(result.results??[]).map(row=>{
   let baselineOnly=false;
   try{const features=JSON.parse(row.features_json) as {baselineOnly?:unknown};baselineOnly=features?.baselineOnly===true;}catch{/* malformed metadata is not treated as baseline-only */}
   return {
    market:row.market,verdict:row.losers_verdict,dropCause:row.drop_cause,horizonDays:row.horizon_days,
    excessPct:row.fwd_excess_vs_benchmark_pct,maePct:row.mae_pct,baselineOnly,
    maeVsStopPct:row.stop!==null&&row.close>0&&row.mae_pct!==null?row.mae_pct-(row.stop/row.close-1)*100:null,
    stopHit:row.stop_hit===null?null:row.stop_hit===1,
   };
  });
  const buckets=buildLoserEvaluation(rows);
  return json({status:"available",rowsRead:rows.length,buckets,minimumSample:30,
   note:"Live journal outcomes only. Baseline-only in_pool rows contribute to the market/horizon benchmark cohort but are excluded from verdict buckets. The cohort includes shortlisted passers and other provider decliners with validated cached history; unvalidated uncached names are not counted. Buckets below 30 benchmark-complete observations expose no performance metrics. This is not an offline backtest or survivorship-adjusted result."});
 }catch(error){
  console.error("Daily Losers evaluation unavailable",error instanceof Error?error.message:"unknown error");
  return json({error:"losers_evaluation_unavailable"},502);
 }
}

async function opportunityAnalysis(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||JSON.stringify(body).length>10000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 let yahooSymbol=typeof p.yahooSymbol==="string"?p.yahooSymbol.trim().toUpperCase():"";
 const suppliedName=typeof p.name==="string"?p.name.trim():"";
 const assetType=p.assetType as "equity"|"etf",currency=p.currency as "USD"|"MYR",requestedVolatilityClass=p.volatilityClass as "low"|"normal"|"high"|"auto";
 const quantity=p.quantity===null||p.quantity===undefined||p.quantity===""?null:Number(p.quantity);
 const spend=p.spend===null||p.spend===undefined||p.spend===""?null:Number(p.spend);
 const manualFee=p.fee===undefined||p.fee===""?null:Number(p.fee);
 if(Number(request.headers.get("content-length")??"0")>10000)return json({error:"request_too_large"},413);
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||(yahooSymbol!==""&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooSymbol)))return json({error:"invalid_ticker_or_symbol"},400);
 if(!["equity","etf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency))||!["low","normal","high","auto"].includes(String(requestedVolatilityClass)))return json({error:"invalid_instrument_settings"},400);
 if((quantity===null)===(spend===null)||[quantity,spend,manualFee].some(v=>v!==null&&(!Number.isFinite(v)||v<0))||(quantity!==null&&quantity<=0)||(spend!==null&&spend<=0))return json({error:"provide_positive_quantity_or_spend_and_valid_fee"},400);
 try{
  const holdingsResult=await env.DB.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,manual_price,vol_class FROM holdings ORDER BY ticker").all<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;manual_price:number|null;vol_class:"low"|"normal"|"high"}>();
   const holdings=holdingsResult.results??[];
   const existing=holdings.find(h=>h.ticker===ticker)??null;
   const guessedBursaSymbol=!yahooSymbol||yahooSymbol===ticker||yahooSymbol===ticker+".KL";
   if(currency==="MYR"&&guessedBursaSymbol){
    const companyName=suppliedName||existing?.name||ticker;
    const resolved=await resolveBursaYahooSymbol(ticker,companyName,env.CACHE);
    if(!resolved)return json({error:"yahoo_symbol_unresolved",message:"Yahoo Finance could not confidently match "+ticker+" ("+companyName+") to a Bursa-listed instrument. No market analysis was run."},422);
    yahooSymbol=resolved;
    if(existing&&existing.yahoo_symbol!==resolved)await env.DB.prepare("UPDATE holdings SET yahoo_symbol=?,updated_at=? WHERE ticker=?").bind(resolved,new Date().toISOString(),ticker).run();
   }else if(!yahooSymbol)yahooSymbol=ticker;
   const market=await getYahooDailyData(yahooSymbol,env.CACHE);
  const latest=market.candles[market.candles.length-1];if(!latest)return json({error:"market_data_unavailable"},502);
  if(market.currency&&market.currency!==currency)return json({error:"currency_mismatch",message:"Yahoo Finance reports "+market.currency+" for this symbol; selected currency is "+currency+"."},422);
  const asOf=yahooCandleDate(latest.timestamp,market.exchangeTimezone);
  const freshness=assessMarketFreshness(asOf,market.exchangeTimezone,new Date());
  const candles=market.candles,indicators=calculateIndicators(candles);
  const volatilityAtr=indicators.adaptive.atr??indicators.atr14;
  const volatilityAtrPct=volatilityAtr!==null&&latest.close>0?volatilityAtr/latest.close*100:null;
  const autoVolatilityMode=env.LOSERS_AUTO_VOLATILITY==="off"?"off":"on";
  const automaticVolatilityClass=requestedVolatilityClass==="auto"&&autoVolatilityMode==="on"?classifyVolatility(volatilityAtrPct,null):null;
  const volatilityClass=requestedVolatilityClass==="auto"?(automaticVolatilityClass??"normal"):requestedVolatilityClass;
  // volatilityClassShadow is retained as a compatibility alias of the computed class (no longer a shadow value).
  const volatilityClassShadow=automaticVolatilityClass;
  const volatilityClassSource=requestedVolatilityClass!=="auto"?"manual":autoVolatilityMode==="off"?"auto_disabled":automaticVolatilityClass===null?"auto_fallback_insufficient_data":"auto_atr_pct";
  const high52Week=candles.length>=200?Math.max(...candles.map(c=>c.high)):null;
  const settings=await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('max_loss_pct','rr_min')").all<{key:string;value:string}>();
  const config=new Map((settings.results??[]).map(row=>[row.key,Number(row.value)]));
  const maxLossPct=config.get("max_loss_pct"),minimumRewardRisk=config.get("rr_min");
  const bracket=calculateBracket({assetType,currency,last:latest.close,averageCost:latest.close,volatilityClass,atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,sma30:indicators.sma[30],high52Week,maxLossPct:maxLossPct!==undefined&&Number.isFinite(maxLossPct)?maxLossPct:20,minimumRewardRisk:minimumRewardRisk!==undefined&&Number.isFinite(minimumRewardRisk)?minimumRewardRisk:1.5,adaptive:{...indicators.adaptive,barsAvailable:indicators.barsAvailable}});
    if(existing&&(existing.currency!==currency||existing.asset_type!==assetType))return json({error:"existing_position_mismatch",message:"This ticker already exists with a different currency or asset type. Review Holdings first."},422);
  const cashRows=await env.DB.prepare("SELECT currency,SUM(amount) AS amount FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";amount:number}>();
  const cashByCurrency:Record<"USD"|"MYR",number>={USD:0,MYR:0};for(const row of cashRows.results??[])cashByCurrency[row.currency]=Number(row.amount)||0;
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const combinedPower=calculateCombinedBuyingPower(cashByCurrency,fx?.rate??null,currency);
  const cashComplete=combinedPower!==null;
  const combinedMyr=combinedPower?.combinedMyr??null;
  const cash=combinedPower?.available??cashByCurrency[currency];
  let usdMarketValue=0,myrMarketValue=0,valuationComplete=true;
  for(const marketCurrency of ["USD","MYR"] as const){
   const marketHoldings=holdings.filter(h=>h.currency===marketCurrency&&h.qty>0);
   if(marketHoldings.length>12)valuationComplete=false;
   await Promise.all(marketHoldings.slice(0,12).map(async h=>{
    let price=h.manual_price;
    if(h.ticker===ticker)price=latest.close;
    else if(h.asset_type!=="mmf"&&h.yahoo_symbol){try{const data=await getYahooDailyData(h.yahoo_symbol,env.CACHE);const latestHoldingCandle=data.candles.at(-1);price=latestHoldingCandle?.close??null;if(!latestHoldingCandle||assessMarketFreshness(yahooCandleDate(latestHoldingCandle.timestamp,data.exchangeTimezone),data.exchangeTimezone,new Date()).status!=="fresh")valuationComplete=false;}catch{price=null;}}
    else if(h.asset_type!=="mmf"&&!h.yahoo_symbol)valuationComplete=false;
    if(price===null||!Number.isFinite(price)){valuationComplete=false;return;}
    if(marketCurrency==="USD")usdMarketValue+=h.qty*price;else myrMarketValue+=h.qty*price;
   }));
  }
  const portfolioValueMyr=valuationComplete&&fx?.rate!==undefined
   ?myrMarketValue+usdMarketValue*fx.rate+cashByCurrency.MYR+cashByCurrency.USD*fx.rate:null;
  let scenarioQuantity=quantity??(spend!==null?spend/latest.close:null);
  const automaticExitPolicy=scenarioQuantity!==null?calculateAutomaticExitPolicy({ticker,assetType,currency,quantity:scenarioQuantity,volatilityClass,confidence:indicators.adaptive.confidence,maturityStage:indicators.adaptive.maturityStage,riskReward1:bracket.riskReward1,riskReward2:bracket.riskReward2}):null;
  let feeEstimate=scenarioQuantity!==null?estimateMoomooMyBuyFees({market:currency==="USD"?"US":"MY",instrument:assetType==="etf"?"etf":"equity",quantity:scenarioQuantity,price:latest.close,usdMyr:fx?.rate??null}):null;
  let fee=manualFee??feeEstimate?.totalKnownFees??0;
  if(quantity===null&&spend!==null){
   for(let iteration=0;iteration<4;iteration++){
    scenarioQuantity=Math.max(0,(spend-fee)/latest.close);
    if(automaticExitPolicy?.lotSize&&automaticExitPolicy.lotSize>0)scenarioQuantity=Math.floor((scenarioQuantity+1e-10)/automaticExitPolicy.lotSize)*automaticExitPolicy.lotSize;
    if(scenarioQuantity<=0){feeEstimate=null;break;}
    feeEstimate=estimateMoomooMyBuyFees({market:currency==="USD"?"US":"MY",instrument:assetType==="etf"?"etf":"equity",quantity:scenarioQuantity,price:latest.close,usdMyr:fx?.rate??null});
    const nextFee=manualFee??feeEstimate.totalKnownFees;
    if(Math.abs(nextFee-fee)<1e-8){fee=nextFee;break;}
    fee=nextFee;
   }
  }
  const input={currency,entry:latest.close,quantity,spend,fee,lotSize:automaticExitPolicy?.lotSize??null,cash,cashComplete,existingQuantity:existing?.qty??0,existingAverageCost:existing?.avg_cost??0,existingMarketValue:existing?existing.qty*latest.close:0,portfolioValueMyr,usdMyrRate:fx?.rate??null,bracket,freshnessStatus:(freshness.status==="fresh"?"fresh":freshness.status==="stale"?"stale":"unknown") as "fresh"|"stale"|"unknown"};
  const analysis=analyseOpportunity(input);
  const finalScenarioQuantity=analysis.projectedQuantity??analysis.estimatedQuantity;
  const finalExitPolicy=finalScenarioQuantity!==null?calculateAutomaticExitPolicy({ticker,assetType,currency,quantity:finalScenarioQuantity,volatilityClass,confidence:indicators.adaptive.confidence,maturityStage:indicators.adaptive.maturityStage,riskReward1:bracket.riskReward1,riskReward2:bracket.riskReward2}):null;
  const proposedExitPlan=finalScenarioQuantity!==null&&finalScenarioQuantity>0?calculateExitPlan({quantity:finalScenarioQuantity,policy:finalExitPolicy,policySource:finalExitPolicy?"automatic":undefined,tp1Price:bracket.takeProfit1,tp2Price:bracket.takeProfit2,stopPrice:bracket.stopLoss}):null;
  if(indicators.signal.label==="Negative")analysis.reasons.push("The technical rule-count signal is Negative; review the thesis before adding exposure.");
  if(indicators.rsi14!==null&&indicators.rsi14>=70)analysis.reasons.push("RSI(14) is at or above 70; momentum is elevated and a pullback is possible.");
  const existingBracket=existing?calculateBracket({assetType:existing.asset_type as "equity"|"etf"|"mmf",currency:existing.currency,last:latest.close,averageCost:existing.avg_cost,volatilityClass:existing.vol_class,atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,sma30:indicators.sma[30],high52Week,adaptive:{...indicators.adaptive,barsAvailable:indicators.barsAvailable}}):null;
  const existingTrailing=existing?await env.DB.prepare("SELECT trailing_stop FROM position_trailing_state WHERE ticker=?").bind(ticker).first<{trailing_stop:number|null}>():null;
  const existingEffectiveStop=existingBracket?.stopLoss===null||existingBracket?.stopLoss===undefined?existingTrailing?.trailing_stop??null:Math.max(existingBracket.stopLoss,existingTrailing?.trailing_stop??existingBracket.stopLoss);
  const existingManagement=existing&&existingBracket?advisePosition({assetType:existing.asset_type as "equity"|"etf"|"mmf",quantity:existing.qty,averageCost:existing.avg_cost,last:latest.close,atr14:indicators.adaptive.atr??indicators.atr14,stopLoss:existingEffectiveStop,takeProfit1:existingBracket.takeProfit1,takeProfit2:existingBracket.takeProfit2,stopAboveCost:existingEffectiveStop!==null&&existingEffectiveStop>existing.avg_cost,bracketStatus:existingBracket.status,signal:indicators.signal.label,rsi14:indicators.adaptive.rsi??indicators.rsi14,analysisMode:indicators.adaptive.mode,confidence:indicators.adaptive.confidence,barsAvailable:indicators.barsAvailable,atrPeriod:indicators.adaptive.atrPeriod,rsiPeriod:indicators.adaptive.rsiPeriod,swingPeriod:indicators.adaptive.swingPeriod}):null;
  if(existingManagement?.status==="stop_breached"){analysis.verdict="avoid_adding_risk";analysis.reasons.push("The existing position has breached its current stop reference. Review the existing risk before considering any additional purchase.");}
  else if(existingManagement&&analysis.verdict==="potential_setup"){analysis.verdict="hold_manage_existing";analysis.reasons.push("This ticker is already held. Review the current position-management status before adding more exposure.");}
  const accumulation=existing&&existingBracket&&existingManagement?adviseAccumulation({freshness:freshness.status==="fresh"?"fresh":freshness.status==="stale"?"stale":"unknown",assetType:existing.asset_type as "equity"|"etf"|"mmf",currentPrice:latest.close,stopLoss:existingEffectiveStop,takeProfit1:existingBracket.takeProfit1,rewardRisk1:existingBracket.riskReward1,signal:indicators.signal.label,rsi14:indicators.adaptive.rsi??indicators.rsi14,managementStatus:existingManagement.status,cashAfter:analysis.cashAfter,projectedWeightPct:analysis.projectedWeightPct,projectedQuantity:analysis.projectedQuantity,projectedAverageCost:analysis.projectedAverageCost,fee}):null;
  const decisionScenarios=existing?comparePositionScenarios({currency,currentQuantity:existing.qty,averageCost:existing.avg_cost,currentPrice:latest.close,stopLoss:existingEffectiveStop,proposedAddQuantity:analysis.estimatedQuantity,purchaseFee:fee,cashAvailable:cash,cashAfterProposedAdd:analysis.cashAfter,currencyPortfolioValue:null,combinedPortfolioValueMyr:portfolioValueMyr,usdMyr:fx?.rate??null}):null;
  return json({ticker,name:existing?.name??ticker,assetType,currency,yahooSymbol,volatilityClass,volatilityClassShadow,volatilityClassSource,volatilityClassMode:requestedVolatilityClass==="auto"?autoVolatilityMode:"manual",volatilityAtrPct,source:market.source,asOf,exchangeTimezone:market.exchangeTimezone,freshness,latestClose:latest.close,indicators,bracket,analysis,feeEstimate,proposedExitPlan,existingBracket,existingEffectiveStop,existingManagement,accumulation,decisionScenarios,cash:{currency,available:cash,portfolioValueMyr,combinedPortfolioValueMyr:portfolioValueMyr,valuationComplete,concentrationBasis:"combined_usd_myr_myr"},existingPosition:existing?{ticker:existing.ticker,name:existing.name,quantity:existing.qty,averageCost:existing.avg_cost,marketValue:existing.qty*latest.close}:null,candles:candles.slice(-120).map(c=>({date:yahooCandleDate(c.timestamp,market.exchangeTimezone),high:c.high,low:c.low,close:c.close})),generatedAt:new Date().toISOString()});
 }catch(error){console.error("Opportunity analysis failed",{ticker,yahooSymbol,reason:error instanceof Error?error.message:"unknown"});return json({error:"opportunity_analysis_unavailable",message:error instanceof Error?error.message:"Market data or portfolio cash could not be loaded."},502);}
}

const REQUIRED_SCHEMA:{table:string;columns:string[]}[]=[
 {table:"holdings",columns:["ticker","qty","avg_cost","currency"]},
 {table:"transactions",columns:["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"]},
 {table:"settings",columns:["key","value"]},
 {table:"chat_messages",columns:["session_id","role","content","ts"]},
 {table:"position_monitoring_history",columns:["ticker","as_of_date","recorded_at","close_price","status","evidence_score","evidence_confidence","evidence_json","levels_authority"]},
 {table:"position_trailing_state",columns:["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","updated_at"]},
 {table:"portfolio_mutations",columns:["actor","idempotency_key","request_hash","operation","request_json","status","created_at"]},
 {table:"cash_movements",columns:["id","currency","movement_type","amount","description","reference_ticker","ts","actor"]},
 {table:"dividends",columns:["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"]},
 {table:"portfolio_value_history",columns:["currency","snapshot_date","recorded_at","total_value","net_external_flow","completeness"]},
 {table:"holding_ai_analyses",columns:["id","ticker","created_at","model","prompt_version","news_snapshot_json","analysis_text","created_by"]},
 {table:"decision_journal",columns:["id","ticker","as_of_date","policy_version","action","news_decision","close","features_json","created_at"]},
 {table:"decision_outcome",columns:["journal_id","horizon_days","resolved_at"]},
 {table:"instrument_config",columns:["ticker","asset_type","sellable","lot_size","fractional","strategy","updated_at"]},
 {table:"loser_candidate_journal",columns:["id","market","ticker","yahoo_symbol","as_of_date","policy_version","losers_verdict","drop_cause","close","features_json","in_pool","created_at"]},
 {table:"loser_watchlist",columns:["market","ticker","added_date","expires_date","trigger_level","trigger_text","last_verdict","updated_at"]},
 {table:"loser_outcome",columns:["journal_id","horizon_days","fwd_return_pct","fwd_excess_vs_benchmark_pct","mae_pct","mfe_pct","stop_hit","resolved_at"]},
];
async function releaseReadiness(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 const deployment=env.CF_VERSION_METADATA?{versionId:env.CF_VERSION_METADATA.id,versionTag:env.CF_VERSION_METADATA.tag,createdAt:env.CF_VERSION_METADATA.timestamp}:null;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured",workerVersion:env.APP_VERSION??"unversioned",deployment},503);
 try{
  const tablesResult=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>();
  const available=new Set((tablesResult.results??[]).map(row=>row.name));
  const checks=await Promise.all(REQUIRED_SCHEMA.map(async expected=>{
   if(!available.has(expected.table))return {table:expected.table,ready:false,missingTable:true,missingColumns:expected.columns};
   const columns=await env.DB!.prepare("PRAGMA table_info("+expected.table+")").all<{name:string}>();
   const present=new Set((columns.results??[]).map(column=>column.name));
   const missingColumns=expected.columns.filter(column=>!present.has(column));
   return {table:expected.table,ready:missingColumns.length===0,missingTable:false,missingColumns};
  }));
  const ready=checks.every(check=>check.ready);
  return json({status:ready?"ready":"incomplete",workerVersion:env.APP_VERSION??"unversioned",deployment,checkedAt:new Date().toISOString(),database:{ready,tables:checks}});
 }catch{
  return json({status:"unavailable",error:"schema_check_failed",workerVersion:env.APP_VERSION??"unversioned",deployment},503);
 }
}


async function runDecisionOutcomesBackfillNow(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB||!env.CACHE)return json({status:"unavailable",error:"database_or_cache_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 const scheduledTime=Date.now();
 try{
  // Refresh the same deterministic report/cache path used by the weekday cron first.
  // This gives the backfill fresh cached Yahoo candles without adding a separate fetch path.
  const captured:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async computed=>{captured.report=computed;return "";});
  if(!captured.report)return json({status:"unavailable",error:"portfolio_report_unavailable",workerVersion:env.APP_VERSION??"unversioned"},502);
  const summary=await runDecisionOutcomeBackfill(env.DB,env.CACHE,scheduledTime);
  console.info("Manual Decision Engine outcome backfill completed",summary);
  return json({status:summary.status==="error"?"error":"complete",workerVersion:env.APP_VERSION??"unversioned",
   triggeredAt:new Date(scheduledTime).toISOString(),mode:"on",policyVersion:"decision_v2.0",measurementOnly:true,
   reportRefreshed:true,backfill:summary,
   note:"This is a measurement-only refresh. The backfill uses cached Yahoo daily candles populated by the normal report refresh; horizons without complete future trading bars remain pending."},
   summary.status==="error"?502:200);
 }catch(error){
  console.error("Manual Decision Engine outcome backfill failed",error instanceof Error?error.message:"unknown error");
  return json({status:"error",error:"decision_outcome_backfill_failed",workerVersion:env.APP_VERSION??"unversioned"},502);
 }
}


async function decisionOutcomesReadiness(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB||!env.CACHE)return json({status:"unavailable",error:"database_or_cache_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 const result=await getDecisionOutcomeReadiness(env.DB,env.CACHE,Date.now());
 return json({ ...result, workerVersion:env.APP_VERSION??"unversioned", mode:"on", policyVersion:"decision_v2.0", measurementOnly:true },result.status==="available"?200:503);
}

async function decisionOutcomesEvaluation(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 try{
  const result=await getDecisionOutcomeEvaluation(env.DB);
  return json({status:"available",workerVersion:env.APP_VERSION??"unversioned",
   checkedAt:new Date().toISOString(),mode:"on",policyVersion:"decision_v2.0",measurementOnly:true,...result,
   aggregateScope:"horizons is the legacy all-policy aggregate; use byPolicyVersion for comparisons.",
   note:"Descriptive journal observations only. Paired actions compare v1 labels with v2 legacy-mapped labels. Flip rates compare consecutive user-facing labels per ticker. These are observations, not predictive performance claims."});
 }catch(error){
  console.error("Decision outcome evaluation unavailable",error instanceof Error?error.message:"unknown error");
  return json({status:"unavailable",error:"decision_outcome_evaluation_failed",workerVersion:env.APP_VERSION??"unversioned"},503);
 }
}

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

async function history(request:Request,env:Env):Promise<Response>{const user=await requireAccess(request,env);if(user instanceof Response)return user;const id=new URL(request.url).searchParams.get("session_id");if(!id||!isValidSessionId(id))return json({error:"invalid_session_id"},400);return json({messages:await readChatContext(env.CACHE,user.subject,id)})}
export default{async fetch(request:Request,env:Env):Promise<Response>{const u=new URL(request.url);if(request.method==="GET"&&u.pathname==="/health")return json({status:"ok",version:env.APP_VERSION??"unversioned",deployment:env.CF_VERSION_METADATA?{versionId:env.CF_VERSION_METADATA.id,versionTag:env.CF_VERSION_METADATA.tag,createdAt:env.CF_VERSION_METADATA.timestamp}:null});if(request.method==="POST"&&u.pathname==="/api/simulations/historical")return historicalSimulation(request,env);if(request.method==="POST"&&u.pathname==="/api/research/historical-universe")return historicalUniverseResearch(request,env);if(request.method==="GET"&&u.pathname==="/api/diagnostics")return releaseReadiness(request,env);if(request.method==="GET"&&u.pathname==="/api/decision-outcomes/readiness")return decisionOutcomesReadiness(request,env);if(request.method==="GET"&&u.pathname==="/api/decision-outcomes/evaluation")return decisionOutcomesEvaluation(request,env);if(request.method==="POST"&&u.pathname==="/api/decision-outcomes/backfill")return runDecisionOutcomesBackfillNow(request,env);if(request.method==="POST"&&u.pathname==="/api/chat")return chat(request,env);if(request.method==="GET"&&u.pathname==="/api/history")return history(request,env);if(request.method==="GET"&&u.pathname==="/api/dashboard")return dashboard(request,env);if(request.method==="GET"&&u.pathname==="/api/news")return newsEndpoint(request,env);const holdingAnalysisMatch=u.pathname.match(/^\/api\/positions\/([^/]+)\/(analyses|analyse)$/);if(holdingAnalysisMatch){let ticker:string;try{ticker=decodeURIComponent(holdingAnalysisMatch[1])}catch{return json({error:"invalid_ticker"},400)}if(request.method==="GET"&&holdingAnalysisMatch[2]==="analyses")return holdingAnalyses(request,env,ticker);if(request.method==="POST"&&holdingAnalysisMatch[2]==="analyse")return createHoldingAnalysis(request,env,ticker);return json({error:"method_not_allowed"},405)}if(request.method==="GET"&&u.pathname==="/api/opportunities/losers")return opportunityLosers(request,env);if(request.method==="POST"&&u.pathname==="/api/opportunities/losers/plan")return planLosersBasketEndpoint(request,env);if(request.method==="GET"&&u.pathname==="/api/opportunities/losers/queue-status")return loserBaselineQueueStatus(request,env);if(request.method==="POST"&&u.pathname==="/api/opportunities/losers/run-research")return runLoserBaselineResearchNow(request,env);if(request.method==="GET"&&u.pathname==="/api/opportunities/losers/evaluation")return losersEvaluation(request,env);if(request.method==="POST"&&u.pathname==="/api/opportunities/analyse")return opportunityAnalysis(request,env);if(request.method==="POST"&&u.pathname==="/api/fees/estimate")return estimateTradeFees(request,env);if(request.method==="GET"&&u.pathname==="/api/export")return exportBackup(request,env);if(request.method==="POST"&&u.pathname==="/api/restore/preview")return restorePreview(request,env);if(request.method==="POST"&&u.pathname==="/api/restore/confirm")return restoreConfirm(request,env);if(request.method==="POST"&&u.pathname==="/api/import/preview")return previewImport(request,env);if(request.method==="POST"&&u.pathname==="/api/import/confirm")return confirmImport(request,env);if(request.method==="GET"&&u.pathname==="/api/activity")return activity(request,env);if(request.method==="GET"&&u.pathname==="/api/cash-movements")return cashMovements(request,env);if(request.method==="POST"&&u.pathname==="/api/cash-movements")return createCashMovement(request,env);if(request.method==="GET"&&u.pathname==="/api/portfolio-history")return portfolioHistory(request,env);if(request.method==="POST"&&u.pathname==="/api/positions")return createPosition(request,env);const tradeMatch=request.method==="POST"?u.pathname.match(/^\/api\/positions\/([^/]+)\/trades$/):null;if(tradeMatch){let ticker:string;try{ticker=decodeURIComponent(tradeMatch[1])}catch{return json({error:"invalid_ticker"},400)}return tradePosition(request,env,ticker)}const navMatch=request.method==="PUT"?u.pathname.match(/^\/api\/positions\/([^/]+)\/nav$/):null;if(navMatch){let ticker:string;try{ticker=decodeURIComponent(navMatch[1])}catch{return json({error:"invalid_ticker"},400)}return updatePositionNav(request,env,ticker)}const deleteMatch=request.method==="DELETE"?u.pathname.match(/^\/api\/positions\/([^/]+)$/):null;if(deleteMatch){let ticker:string;try{ticker=decodeURIComponent(deleteMatch[1])}catch{return json({error:"invalid_ticker"},400)}return deletePosition(request,env,ticker)}const metadataMatch=request.method==="PATCH"?u.pathname.match(/^\/api\/positions\/([^/]+)$/):null;if(metadataMatch){let ticker:string;try{ticker=decodeURIComponent(metadataMatch[1])}catch{return json({error:"invalid_ticker"},400)}return updatePositionMetadata(request,env,ticker)}const chartMatch=request.method==="GET"?u.pathname.match(/^\/api\/positions\/([^/]+)\/chart$/):null;if(chartMatch){let ticker:string;try{ticker=decodeURIComponent(chartMatch[1])}catch{return json({error:"invalid_ticker"},400)}return positionChart(request,env,ticker);}if(u.pathname.startsWith("/api/"))return json({error:"not_found"},404);if(request.method==="GET"||request.method==="HEAD")return secureAsset(await env.ASSETS.fetch(request));return json({error:"method_not_allowed"},405)},scheduled(controller:ScheduledControllerLike,env:Env,ctx:ExecutionContextLike):void{ctx.waitUntil((async()=>{if(env.DB)await cleanupExpiredChatRateLimits(env.DB,controller.scheduledTime);if(controller.cron==="30 9 * * 1-5")await runLoserResearchBackfill(env,controller.scheduledTime);else await runDailyPortfolioSnapshot(env,controller.scheduledTime)})())}};

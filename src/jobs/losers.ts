import { malaysiaDate } from "../time";
import { getYahooDailyData, yahooCandleDate } from "../data/yahoo";
import { resolveBursaYahooSymbol } from "../data/yahoo-symbol";
import { calculateLiquidityMetrics, BURSA_LIQUIDITY_RULES, US_LIQUIDITY_RULES } from "../data/movers";
import { buildLosersAssessment } from "../calc/losers/assessment";
import { calculateLoserOutcomes } from "../calc/losers/outcomes";
import { countObservedTradingSessionsSinceDrop, expectedCompletedSessionDate } from "../calc/losers/scheduled";
import { classifyDropCause } from "../calc/losers/drop-cause";
import { upsertLoserJournal, upsertLoserWatchlist, markLoserWatchlistTriggered, getPreviousLoserRegimeInput, listPendingLoserOutcomes, listActiveLoserWatchlistWithSymbols, upsertLoserOutcomes, markLoserWatchlistExpired, claimLoserBaselineQueue, markLoserBaselineQueue, normalizeLoserBaselineBatchSize, resolveLoserBatchCeiling } from "../calc/losers/journal";
import { loadLoserNews } from "../news/losers";
import { saveLoserAssessments, hasLoserAssessment, resolveLoserResultTtlMs, loserProviderSnapshotFingerprint, type LoserAssessmentToSave } from "../calc/losers/assessment-store";
import { getBursaEquityTickToPriceRatioPct } from "../calc/ticks";
import type { Env } from "../types";

export async function runLoserResearchBackfill(env:Env,scheduledTime:number,options:{baselineQueueOnly?:boolean;baselineQueueBatchSize?:number;baselineQueueMarket?:"US"|"MY"|null}={}):Promise<{
 status:"complete"|"skipped"|"error";asOfDate:string;yahooSymbolsUsed:number;tickerGroupsProcessed:number;
 watchlistReevaluated:number;watchlistTriggered:number;watchlistDeferred:number;
 outcomeRowsUpserted:number;outcomeTickersDeferred:number;newsChecked:number;
 baselineQueueProcessed:number;baselineQueueRejected:number;baselineQueueDeferred:number;baselineQueueClaimed:number;
}>{
 const asOfDate=malaysiaDate(scheduledTime);
 const baselineQueueOnly=options.baselineQueueOnly===true;
 const baselineQueueBatchSize=normalizeLoserBaselineBatchSize(options.baselineQueueBatchSize,resolveLoserBatchCeiling(env.LOSERS_QUEUE_BATCH_MAX));
 const summary={status:"complete" as const,asOfDate,yahooSymbolsUsed:0,tickerGroupsProcessed:0,watchlistReevaluated:0,watchlistTriggered:0,watchlistDeferred:0,outcomeRowsUpserted:0,outcomeTickersDeferred:0,newsChecked:0,baselineQueueProcessed:0,baselineQueueRejected:0,baselineQueueDeferred:0,baselineQueueClaimed:0};
 if(!env.DB||env.LOSERS_PIPELINE_V2!=="on")return {...summary,status:"skipped"};
 try{
  const [watchlistRows,pendingRows,baselineQueueRows]=await Promise.all([
   baselineQueueOnly?Promise.resolve([]):listActiveLoserWatchlistWithSymbols(env.DB,asOfDate,200),
   baselineQueueOnly?Promise.resolve([]):listPendingLoserOutcomes(env.DB,asOfDate,500),
   claimLoserBaselineQueue(env.DB,baselineQueueOnly?baselineQueueBatchSize:2,new Date(scheduledTime),baselineQueueOnly?(options.baselineQueueMarket??null):null).catch(error=>{console.warn("Daily Losers baseline queue unavailable; existing research backfill will continue",error instanceof Error?error.message:"unknown error");return []; }),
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
   const symbol=market==="US"?"^GSPC":"^KLSE";
   let benchmarkCached=false;
   if(env.CACHE){
    const cached=await env.CACHE.get("market:yahoo:daily:v5:"+symbol);
    if(cached){try{const parsed=JSON.parse(cached) as {symbol?:string;candles?:unknown};benchmarkCached=parsed.symbol===symbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed cache */}}
   }
   if(!benchmarkCached){if(summary.yahooSymbolsUsed>=12)continue;summary.yahooSymbolsUsed++;}
   try{benchmarks.set(market,await getYahooDailyData(symbol,env.CACHE));}
   catch{benchmarks.set(market,null);console.warn("Daily Losers benchmark unavailable",market,symbol);}
  }
  summary.baselineQueueClaimed=baselineQueueRows.length;
  type DailyResult={ok:true;daily:Awaited<ReturnType<typeof getYahooDailyData>>}|{ok:false;error:unknown};
  const prefetchedDaily=new Map<string,Promise<DailyResult>>();
  if(baselineQueueOnly){
   // Overlap Yahoo latency for the whole claimed batch instead of fetching one symbol at a time.
   for(const queued of baselineQueueRows){
    const symbol=queued.yahoo_symbol;
    if(!(queued.market==="US"||/^\d{4,6}\.KL$/.test(symbol))||prefetchedDaily.has(symbol))continue;
    let cached=false;
    if(env.CACHE){
     const text=await env.CACHE.get("market:yahoo:daily:v5:"+symbol);
     if(text){try{const parsed=JSON.parse(text) as {symbol?:string;candles?:unknown};cached=parsed.symbol===symbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refetch malformed history */}}
    }
    if(!cached){if(summary.yahooSymbolsUsed>=12)continue;summary.yahooSymbolsUsed++;}
    prefetchedDaily.set(symbol,getYahooDailyData(symbol,env.CACHE).then(daily=>({ok:true as const,daily}),error=>({ok:false as const,error})));
   }
  }
  const resultTtlMs=resolveLoserResultTtlMs(env);
  const assessmentRowsToSave:LoserAssessmentToSave[]=[];
  const queueJournalRows:Parameters<typeof upsertLoserJournal>[1]=[];
  const processedQueueIds:string[]=[];
  for(const queued of baselineQueueRows.slice(0,baselineQueueOnly?baselineQueueBatchSize:2)){
   const existingJournal=await env.DB.prepare("SELECT features_json FROM loser_candidate_journal WHERE market=? AND ticker=? AND as_of_date=? AND policy_version='losers_v2.0' LIMIT 1")
    .bind(queued.market,queued.ticker,queued.provider_session_date).first<{features_json:string}>();
   if(existingJournal){
    let alreadyFullyAssessed=false;
    try{const features=JSON.parse(existingJournal.features_json) as {fullUniverseAssessment?:unknown;shortlisted?:unknown};alreadyFullyAssessed=features.fullUniverseAssessment===true||features.shortlisted===true;}catch{/* malformed journal metadata is not trusted */}
    // Only skip when the displayable assessment is also saved; otherwise recompute so the list can render it.
    if(alreadyFullyAssessed&&await hasLoserAssessment(env.DB,queued.market,queued.ticker,queued.provider_session_date,resultTtlMs,loserProviderSnapshotFingerprint({ticker:queued.ticker,price:queued.provider_price,changePercent:queued.provider_change_pct,volume:queued.provider_volume,tradedValue:queued.provider_traded_value,providerAsOf:queued.provider_as_of,tradingStatus:queued.trading_status})).catch(()=>false)){await markLoserBaselineQueue(env.DB,queued.id,"processed",null);summary.baselineQueueProcessed++;continue;}
   }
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
   const prefetched=prefetchedDaily.get(yahooSymbol);
   let daily:Awaited<ReturnType<typeof getYahooDailyData>>;
   if(prefetched){
    const result=await prefetched;
    if(!result.ok){await markLoserBaselineQueue(env.DB,queued.id,"retry",result.error instanceof Error?result.error.message:"Yahoo history unavailable.");summary.baselineQueueDeferred++;continue;}
    daily=result.daily;
   }else{
    if(!hasDailyCache&&summary.yahooSymbolsUsed>=12){await markLoserBaselineQueue(env.DB,queued.id,"defer","Yahoo history deferred by the request budget; retry after cooldown.");summary.baselineQueueDeferred++;continue;}
    if(!hasDailyCache)summary.yahooSymbolsUsed++;
    try{daily=await getYahooDailyData(yahooSymbol,env.CACHE);}
    catch(error){await markLoserBaselineQueue(env.DB,queued.id,"retry",error instanceof Error?error.message:"Yahoo history unavailable.");summary.baselineQueueDeferred++;continue;}
   }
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
   const providerEligible=queued.provider_change_pct<0&&queued.provider_price>0&&queued.provider_volume!==null&&queued.provider_volume>0&&
    queued.provider_traded_value!==null&&queued.provider_traded_value>0;
   const hardPass=providerEligible&&(queued.market==="US"
    ?queued.provider_price>=US_LIQUIDITY_RULES.minimumPrice&&candles.length>=US_LIQUIDITY_RULES.minimumCandles&&
     liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d>=US_LIQUIDITY_RULES.minimumActiveDays&&
     liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d>=US_LIQUIDITY_RULES.averageDailyTradedValue20d
    :liquidity.liquidityStatus==="liquid"&&queued.provider_traded_value!==null&&queued.provider_traded_value>=BURSA_LIQUIDITY_RULES.todayTradedValue&&
     tickRatio!==null&&tickRatio<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct&&
     queued.trading_status!=="suspended"&&queued.trading_status!=="halted"&&queued.trading_status!=="unknown");
   if(!hardPass){await markLoserBaselineQueue(env.DB,queued.id,"rejected","Original-session liquidity or trading-status filters did not pass.");summary.baselineQueueRejected++;continue;}
   const drop=classifyDropCause(candles,benchmarkCandles);
   const previousRegimeInput=await getPreviousLoserRegimeInput(env.DB,queued.market,queued.ticker,queued.provider_session_date).catch(()=>null);
   let news:Awaited<ReturnType<typeof loadLoserNews>>["assessments"][number]|null=null;
   if(["gap_event","capitulation","drift_selloff"].includes(drop.dropCause)){
    try{const batch=await loadLoserNews([{ticker:queued.ticker,name:queued.name,market:queued.market,dropCause:drop.dropCause,residualZ:drop.residualZ}],env.CACHE);news=batch.assessments.find(item=>item.ticker===queued.ticker)??null;summary.newsChecked+=batch.checked;}catch{/* unknown news remains a fail-closed assessment input */}
   }
   const assessment=buildLosersAssessment({market:queued.market,candles,benchmarkCandles,
    exchangeName:daily.exchangeName??null,fullExchangeName:daily.fullExchangeName??null,liquidityPassed:true,materialNegativeNews:drop.dropCause==="market_wide"?false:news?.materialNegative??null,
    earningsEvent:news?.earningsRelated??false,unexplainedGap:news?.unexplainedGap??false,
    sessionsSinceDrop:countObservedTradingSessionsSinceDrop(daily.candles.map(candle=>yahooCandleDate(candle.timestamp,daily.exchangeTimezone)),queued.provider_session_date,expectedCompletedSessionDate(queued.market,asOfDate)),previousRegimeInput});
   queueJournalRows.push({market:queued.market,ticker:queued.ticker,yahooSymbol,asOfDate:queued.provider_session_date,
    losersVerdict:assessment.plan.losersVerdict,dropCause:drop.dropCause,retDay:drop.retDay,gapPct:drop.gapPct,relVolume:drop.relVolume,
    residualZ:drop.residualZ,stabilisationCount:assessment.trend.stabilisationCount,trendContext:assessment.trend.trendContext,
    close:latest.close,stop:assessment.plan.stopLoss,tp1:assessment.plan.target,atr:assessment.trend.atr14,
    features:{shortlisted:false,fullUniverseAssessment:true,hardFiltersPassed:true,source:"provider_ranked_decliner_queue",
     providerAsOf:queued.provider_as_of,providerPrice:queued.provider_price,providerTradedValue:queued.provider_traded_value,
     avgDailyTradedValue20d:liquidity.avgDailyTradedValue20d,tradingSessions20d:liquidity.tradingSessions20d,
     activeTradingDays20d:liquidity.activeTradingDays20d,dataFreshnessStatus:"pass",benchmarkAvailable:drop.benchmarkAvailable,
     regime:assessment.regime,regimeCandidate:assessment.regimeCandidate,regimeEvidence:assessment.regimeEvidence,
     regimeConfirmed:assessment.regimeConfirmed,highVol:assessment.highVol,relativeStrength60:assessment.relativeStrength60,
     volatilitySizeFactor:assessment.plan.volatilitySizeFactor,materialNegativeNews:news?.materialNegative??(drop.dropCause==="market_wide"?false:null),
     newsStatus:news?.status??(drop.dropCause==="market_wide"?"not_required":"not_checked"),planReasons:assessment.plan.reasons}});
   assessmentRowsToSave.push({market:queued.market,ticker:queued.ticker,sessionDate:queued.provider_session_date,providerFingerprint:loserProviderSnapshotFingerprint({ticker:queued.ticker,price:queued.provider_price,changePercent:queued.provider_change_pct,volume:queued.provider_volume,tradedValue:queued.provider_traded_value,providerAsOf:queued.provider_as_of,tradingStatus:queued.trading_status}),payload:{
    ticker:queued.ticker,yahooSymbol,name:queued.name,price:queued.provider_price,changePercent:queued.provider_change_pct,volume:queued.provider_volume,
    tradedValue:queued.provider_traded_value,market:queued.market,providerAsOf:queued.provider_as_of,tradingStatus:queued.trading_status??undefined,
    suspensionStatus:queued.market==="MY"?(queued.trading_status??"unknown"):"not_applicable",...liquidity,liquidityStatus:"liquid",
    tickToPriceRatioPct:tickRatio,tickRatioStatus:queued.market==="MY"?"pass":"not_applicable",liquidityReasons:[],historyStatus:"loaded",
    dataFreshnessStatus:"pass",dataSkewSessions:0,dataProviderSessionDate:queued.provider_session_date,dataYahooSessionDate:latestDate,liquidityDataAsOf:latestDate,
    losersV2:{...assessment,news:news?{status:news.status,materialNegative:news.materialNegative,earningsRelated:news.earningsRelated,unexplainedGap:news.unexplainedGap,
     requiredWaitSessions:news.requiredWaitSessions,articles:news.articles.slice(0,3).map(article=>({title:article.title,source:article.source,freshness:article.freshness}))}
     :{status:drop.dropCause==="market_wide"?"not_required":"not_checked",materialNegative:null,earningsRelated:false,unexplainedGap:false,requiredWaitSessions:0,articles:[]}},
   }});
   processedQueueIds.push(queued.id);
  }
  let assessmentSaveSucceeded=true;
  if(assessmentRowsToSave.length)try{await saveLoserAssessments(env.DB,assessmentRowsToSave);}catch(error){
   assessmentSaveSucceeded=false;
   console.warn("Daily Losers assessment save failed",error instanceof Error?error.message:"unknown error");
   for(const id of processedQueueIds){await markLoserBaselineQueue(env.DB,id,"retry","Assessment persistence failed; retry after cooldown.");summary.baselineQueueDeferred++;}
  }
  if(assessmentSaveSucceeded&&queueJournalRows.length)await upsertLoserJournal(env.DB,queueJournalRows);
  if(assessmentSaveSucceeded)for(const id of processedQueueIds){await markLoserBaselineQueue(env.DB,id,"processed",null);summary.baselineQueueProcessed++;}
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
   let cachedDaily=false;
   if(env.CACHE){
    const cached=await env.CACHE.get("market:yahoo:daily:v5:"+group.yahooSymbol);
    if(cached){try{const parsed=JSON.parse(cached) as {symbol?:string;candles?:unknown};cachedDaily=parsed.symbol===group.yahooSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed cache */}}
   }
   if(!cachedDaily){if(summary.yahooSymbolsUsed>=12)break;summary.yahooSymbolsUsed++;}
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
   const observedSessionDates=daily.candles.map(candle=>yahooCandleDate(candle.timestamp,daily.exchangeTimezone));
   for(const row of group.watchlistRows){
    const sessionsSinceAdded=countObservedTradingSessionsSinceDrop(observedSessionDates,row.added_date,latestDate);
    if(sessionsSinceAdded>=10){
     await markLoserWatchlistExpired(env.DB,group.market,group.ticker,latestDate,new Date(scheduledTime).toISOString());
     continue;
    }
    const previousRegimeInput=latestDate?await getPreviousLoserRegimeInput(env.DB,group.market,group.ticker,latestDate).catch(()=>null):null;
    const evidence={key:group.market+":"+group.ticker,group,row,candles:daily.candles,benchmarkCandles,
     exchangeName:daily.exchangeName??null,fullExchangeName:daily.fullExchangeName??null,liquidityPassed,drop,
     sessionsSinceDrop:sessionsSinceAdded,previousRegimeInput};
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

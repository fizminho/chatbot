import type {Command} from "./commands";
import {CommandInputError} from "./commands";
import type {D1Database} from "./types";
import {computeReport,v2BracketAsLegacy} from "./calc/report";
import {calculateIndicators} from "./calc/indicators";
import type {IndicatorSnapshotV2} from "./calc/indicators-v2";
import type {RegimeAssessment} from "./calc/regime";
import {analyseStructure} from "./calc/structure";
import {calculateV2Features} from "./calc/features";
import {classifyTickMarket} from "./calc/ticks";
import {calculateBracket, type BracketResult} from "./calc/brackets";
import {calculateBracketV2, type BracketV2Result} from "./calc/brackets-v2";
import {updateTrailingStateV2, type TrailingStateV2, type TrailingUpdateV2} from "./calc/trailing-v2";
import {advisePosition, type ManagementAdvice} from "./calc/management";
import {compareMonitoringSnapshots, type MonitoringSnapshot} from "./calc/monitoring-history";
import {updateTrailingState, type TrailingState} from "./calc/trailing";
import {calculateAnchoredTargets} from "./calc/exit-plan";
import {buildNewsAwarePortfolioDecision} from "./calc/news-assessment";
import type {ComputedReport} from "./calc/report";
import {decidePosition,buildDecisionActionQueue,type DecisionHistory,type ActionV2} from "./calc/decision";
import {applyDecisionAuthority} from "./calc/decision/authority";
import {buildResearchArtifact,type PreviousResearchSnapshot} from "./calc/research-artifact";
import {formatDecisionV2AttentionSummary,formatDecisionV2Panel} from "./calc/decision/format";
import {loadCachedPortfolioNews, type PortfolioNewsContext} from "./news/context";
import {summarizeNewsFindings} from "./news/findings";
import {applyCachedPortfolioNewsClassifications} from "./news/llm-classifier";

import {getYahooDailyData, getCachedYahooDailyData, yahooCandleDate} from "./data/yahoo";
import {getBenchmarkDailyData,remainingYahooRefreshSlots} from "./data/benchmarks";
import {resolveBursaYahooSymbol} from "./data/yahoo-symbol";
import {getUsdMyrRate} from "./data/fx";
import {calculatePortfolioRiskV2,buildRiskV2Returns,type RiskV2PositionInput,type RiskV2BenchmarkInput} from "./calc/portfolio-risk-v2";
import {replayFifoTradesV2,aggregateDividendIncomeV2,calculateTimeWeightedReturnV2,calculateXirrFromSnapshotsV2} from "./calc/accounting-v2";

import type {KVNamespace} from "./types";
import type {VolClass} from "./commands";
import {defaultInstrumentConfig,fromInstrumentConfigRow,mergeInstrumentConfig,validateInstrumentConfigUpdate,type InstrumentConfigRow} from "./calc/instrument-config";

interface Holding{ticker:string;yahoo_symbol:string|null;name:string;asset_type:string;currency:string;qty:number;avg_cost:number;manual_price:number|null;vol_class:string;updated_at:string}
const stamp=()=>new Date().toISOString();
async function one(db:D1Database,ticker:string):Promise<Holding|null>{return db.prepare("SELECT ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at FROM holdings WHERE ticker=?").bind(ticker).first<Holding>()}
function missing(ticker:string):never{throw new CommandInputError(`${ticker} is not defined. Add it first with /newpos.`)}

export type ReportFormatter=(report:ComputedReport,fallbackText:string)=>Promise<string>;
export interface ExecuteOptions { newsLoader?:(report:ComputedReport)=>Promise<PortfolioNewsContext> }
export async function executeCommand(db:D1Database,command:Command,cache?:KVNamespace,reportFormatter?:ReportFormatter,options:ExecuteOptions={}):Promise<string>{
 switch(command.kind){
 case"help":return ["Commands:","/newpos TICKER YAHOO_SYMBOL TYPE CCY NAME","/add TICKER QTY PRICE [FEE]","/sell TICKER QTY PRICE [FEE]","/holdings","/nav TICKER PRICE (money-market funds only)","/cash USD|MYR AMOUNT","/fxrate TRANSACTION_ID USD_MYR_RATE (fills a missing rate for an older USD trade)","/import followed by CSV: ticker,yahoo_symbol,name,type,ccy,qty,avg_cost,vol_class","/report (combined MYR portfolio basis; native trading amounts retained)","/instrument TICKER [sellable=true|false lot_size=N fractional=true|false min_order_value=N strategy=trend|pullback|value|income|unknown sector=TEXT benchmark=SYMBOL next_event_date=YYYY-MM-DD notes=TEXT]",].join("\n");
 case"report":{
 const holdings=await db.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at FROM holdings ORDER BY ticker").all<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;manual_price:number|null;vol_class:VolClass;updated_at:string}>();
 const rows=holdings.results??[];
 const configResult=await db.prepare("SELECT ticker,asset_type,sellable,lot_size,fractional,min_order_value,strategy,sector,benchmark,next_event_date,notes,updated_at FROM instrument_config").all<InstrumentConfigRow>().catch(()=>({results:[]}));
 const configByTicker=new Map((configResult.results??[]).map(row=>[row.ticker.toUpperCase(),fromInstrumentConfigRow(row)]));
 const marketData=new Map<string,{source:string;date:string;exchangeTimezone:string|null;exchangeName:string|null;fullExchangeName:string|null;splits:Array<{date:string;ratio:number}>;candles:import("./data/yahoo").DatedCandle[];regularMarketPrice:number|null;regularMarketTime:number|null;indicators:ReturnType<typeof calculateIndicators>;indicatorsV2:IndicatorSnapshotV2;regime:RegimeAssessment;benchmarkSymbol:string|null;benchmarkAsOf:string|null;bracket:BracketResult;bracketV2:BracketV2Result}>();
 const trailingByTicker=new Map<string,{state:TrailingState|null;resetReason:"new_position"|"added_shares"|"cost_basis_changed"|"split_adjusted"|null;candidateChandelier:number|null;effectiveStop:number|null;technicalStop:number|null;previousStop:number|null}>();
 const bracketByTicker=new Map<string,BracketResult>();
 const bracketV2ByTicker=new Map<string,BracketV2Result>();
 const levelsAuthorityByTicker=new Map<string,"v1"|"v2">();
 const trailingV2ByTicker=new Map<string,TrailingUpdateV2>();
 const barsHeldByTicker=new Map<string,number|null>();
 const managementByTicker=new Map<string,ManagementAdvice>();
 const priceByTicker=new Map<string,number|null>();
 const fetchStatusByTicker=new Map<string,"succeeded"|"failed"|"not_attempted">();
 const failures:string[]=[];
 let fxRefreshCount=0;
 const reportFx=await getUsdMyrRate(cache).catch(()=>{fxRefreshCount=1;return null;});
 // MYR=X is also a Yahoo symbol. Count a live FX refresh (or an unsuccessful attempt)
 // before allocating the shared 12-symbol report budget to benchmarks and holdings.
 if(reportFx?.source==="yahoo")fxRefreshCount=1;
 const yahooEligible=rows.filter(h=>h.asset_type!=="mmf");
 const benchmarkCurrencies=Array.from(new Set(yahooEligible.map(h=>h.currency)));
 const benchmarkDataByCurrency=new Map<string,Awaited<ReturnType<typeof getBenchmarkDailyData>>>();
 let benchmarkRequestCount=fxRefreshCount;
 await Promise.all(benchmarkCurrencies.map(async currency=>{
  try{
   const data=await getBenchmarkDailyData(currency as "USD"|"MYR",cache);
   if(data.source==="yahoo")benchmarkRequestCount++;
   benchmarkDataByCurrency.set(currency,data);
  }catch(error){benchmarkRequestCount++;failures.push("Benchmark "+currency+": "+(error instanceof Error?error.message:"market data unavailable"));}
 }));
 // Only cache misses consume a Yahoo request slot; cached benchmarks are free for this invocation.
 const refreshSlots=remainingYahooRefreshSlots(benchmarkRequestCount);
 const refreshSymbols=new Set(yahooEligible.slice(0,refreshSlots).map(h=>h.ticker));
 await Promise.all(rows.map(async h=>{
  let price=h.manual_price;
  fetchStatusByTicker.set(h.ticker,"not_attempted");
  if(h.asset_type!=="mmf"&&!refreshSymbols.has(h.ticker)){
   failures.push(h.ticker+": skipped to stay within the free Worker request budget");
  }
  if(h.asset_type!=="mmf"&&refreshSymbols.has(h.ticker)){
   try{
    let yahooSymbol=h.yahoo_symbol;
    if(h.currency==="MYR"&&(!yahooSymbol||yahooSymbol===h.ticker||yahooSymbol===h.ticker+".KL")){
     yahooSymbol=await resolveBursaYahooSymbol(h.ticker,h.name,cache);
     if(yahooSymbol)await db.prepare("UPDATE holdings SET yahoo_symbol=?,updated_at=? WHERE ticker=?").bind(yahooSymbol,stamp(),h.ticker).run();
    }else if(!yahooSymbol)yahooSymbol=h.ticker;
    if(!yahooSymbol)throw new Error("Yahoo Finance symbol could not be resolved for this Bursa holding.");
    const data=await getYahooDailyData(yahooSymbol,cache);
    fetchStatusByTicker.set(h.ticker,data.source==="cache"?"not_attempted":"succeeded");
    const latest=data.candles[data.candles.length-1];
    if(latest){
     price=latest.close;
     const indicators=calculateIndicators(data.candles);
     const high52Week=data.candles.length>=200?Math.max(...data.candles.map(c=>c.high)):null;
     const bracket=calculateBracket({assetType:h.asset_type as "equity"|"etf"|"mmf",currency:h.currency,last:latest.close,averageCost:h.avg_cost,volatilityClass:h.vol_class,atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,sma30:indicators.sma[30],high52Week,adaptive:{...indicators.adaptive,barsAvailable:indicators.barsAvailable}});
     bracketByTicker.set(h.ticker,bracket);
     const benchmark=benchmarkDataByCurrency.get(h.currency);
     const structure=analyseStructure({candles:data.candles,indicators,benchmarkCandles:benchmark?.candles??null,currency:h.currency as "USD"|"MYR",assetType:h.asset_type as "equity"|"etf"|"mmf",exchangeName:data.exchangeName??null,fullExchangeName:data.fullExchangeName??null,last:latest.close,averageCost:h.avg_cost,usdMyrRate:reportFx?.rate??null,feeQuantity:h.qty,targetPolicy:"holding"});
     const {indicatorsV2,regime,bracketV2}=structure;
     bracketV2ByTicker.set(h.ticker,bracketV2);
     levelsAuthorityByTicker.set(h.ticker,indicators.adaptive.mode==="standard"&&indicators.barsAvailable>=60&&bracketV2.stopLoss!==null&&(bracketV2.status==="ready"||bracketV2.status==="no_clean_target")?"v2":"v1");
     marketData.set(h.ticker,{source:data.source,date:yahooCandleDate(latest.timestamp,data.exchangeTimezone),exchangeTimezone:data.exchangeTimezone,exchangeName:data.exchangeName??null,fullExchangeName:data.fullExchangeName??null,splits:data.splits??[],candles:data.candles,regularMarketPrice:data.regularMarketPrice,regularMarketTime:data.regularMarketTime,indicators,indicatorsV2,regime,benchmarkSymbol:benchmark?.symbol??null,benchmarkAsOf:benchmark?.asOf??null,bracket,bracketV2});
    }
   }catch(error){
    fetchStatusByTicker.set(h.ticker,"failed");
    failures.push(h.ticker+": "+(error instanceof Error?error.message:"market data unavailable"));
   }
  }
  priceByTicker.set(h.ticker,price);
 }));
 for(const h of rows){
  if(!bracketByTicker.has(h.ticker)){
   bracketByTicker.set(h.ticker,calculateBracket({assetType:h.asset_type as "equity"|"etf"|"mmf",currency:h.currency,last:priceByTicker.get(h.ticker)??null,averageCost:h.avg_cost,volatilityClass:h.vol_class,atr14:null,swingLow20:null,bollingerUpper20:null,sma30:null,high52Week:null}));
  }
  const b=bracketByTicker.get(h.ticker)!;
  const md=marketData.get(h.ticker);
  managementByTicker.set(h.ticker,advisePosition({
   assetType:h.asset_type as "equity"|"etf"|"mmf",quantity:h.qty,averageCost:h.avg_cost,
   last:priceByTicker.get(h.ticker)??null,atr14:md?.indicators.adaptive.atr??md?.indicators.atr14??null,
   stopLoss:b.stopLoss,takeProfit1:b.takeProfit1,takeProfit2:b.takeProfit2,
   stopAboveCost:b.stopLoss!==null&&b.stopLoss>h.avg_cost,bracketStatus:b.status,
   signal:md?.indicators.signal.label??null,rsi14:md?.indicators.adaptive.rsi??md?.indicators.rsi14??null,
   analysisMode:md?.indicators.adaptive.mode??b.analysisMode,confidence:md?.indicators.adaptive.confidence??b.confidence,
   barsAvailable:md?.indicators.barsAvailable??b.barsAvailable,atrPeriod:md?.indicators.adaptive.atrPeriod??b.atrPeriod,
   rsiPeriod:md?.indicators.adaptive.rsiPeriod??null,swingPeriod:md?.indicators.adaptive.swingPeriod??b.swingPeriod,
   anchoredVwap:md?.indicators.adaptive.anchoredVwap??null,
   aboveVwapSessions:md?.indicators.adaptive.aboveVwapSessions??null,
   higherSwingLow:md?.indicators.adaptive.higherSwingLow??null,
  }));
 }
 const recordedAt=new Date().toISOString();
 const transactions=await db.prepare("SELECT id,ticker,side,qty,price,fee,ts,currency,usd_myr_rate FROM transactions ORDER BY id ASC").all<{id:number;ticker:string;side:"buy"|"sell";qty:number;price:number;fee:number;ts:string;currency:"USD"|"MYR"|null;usd_myr_rate:number|null}>();
 const latestBuyByTicker=new Map<string,{side:"buy"|"sell";ts:string;price:number;qty:number}>();
 const latestTradeByTicker=new Map<string,{side:"buy"|"sell";ts:string;price:number;qty:number}>();
 for(const trade of transactions.results??[]){const key=trade.ticker.toUpperCase();latestTradeByTicker.set(key,trade);if(trade.side==="buy")latestBuyByTicker.set(key,trade);}
 const positionStartDateByTicker=new Map<string,string>();
 const replayByTicker=new Map<string,{quantity:number;startDate:string|null}>();
 for(const trade of transactions.results??[]){
  const key=trade.ticker.toUpperCase();
  const state=replayByTicker.get(key)??{quantity:0,startDate:null};
  if(trade.side==="buy"){if(state.quantity<=1e-9)state.startDate=trade.ts;state.quantity+=trade.qty;}
  else{state.quantity=Math.max(0,state.quantity-trade.qty);if(state.quantity<=1e-9)state.startDate=null;}
  replayByTicker.set(key,state);
 }
 for(const h of rows){const state=replayByTicker.get(h.ticker.toUpperCase());if(state&&state.quantity>0&&Math.abs(state.quantity-h.qty)<=1e-6&&state.startDate)positionStartDateByTicker.set(h.ticker.toUpperCase(),state.startDate);}
 for(const h of rows)if(!bracketV2ByTicker.has(h.ticker))bracketV2ByTicker.set(h.ticker,calculateBracketV2({assetType:h.asset_type as "equity"|"etf"|"mmf",currency:h.currency as "USD"|"MYR",last:priceByTicker.get(h.ticker)??null,averageCost:h.avg_cost,atr14:null,swingLow20:null,candles:[],indicatorsV2:null,regime:"UNKNOWN"}));
 // Update persistent v1 trailing state and v2 high-watermark state only from valid dated Yahoo candles.
 // A position with no new candle retains its last stored watermark and stop.
 for(const h of rows){
  if(h.asset_type==="mmf")continue;
  const previous=await db.prepare("SELECT ticker,quantity,average_cost,highest_close,high_watermark_date,trailing_stop,last_close,last_candle_date,atr_multiplier,updated_at,highest_high,high_watermark_high_date,highest_close_v2,high_watermark_close_date,watermark_mode_v2,trailing_stop_v2,initial_risk_per_share_v2 FROM position_trailing_state WHERE ticker=?").bind(h.ticker).first<{ticker:string;quantity:number;average_cost:number;highest_close:number;high_watermark_date:string;trailing_stop:number|null;last_close:number;last_candle_date:string;atr_multiplier:number;updated_at:string;highest_high:number|null;high_watermark_high_date:string|null;highest_close_v2:number|null;high_watermark_close_date:string|null;watermark_mode_v2:string;trailing_stop_v2:number|null;initial_risk_per_share_v2:number|null}>();
  const previousState:TrailingState|null=previous?{ticker:previous.ticker,quantity:previous.quantity,averageCost:previous.average_cost,highestClose:previous.highest_close,highWatermarkDate:previous.high_watermark_date,trailingStop:previous.trailing_stop,lastClose:previous.last_close,lastCandleDate:previous.last_candle_date,atrMultiplier:previous.atr_multiplier,updatedAt:previous.updated_at}:null;
  const previousStateV2:TrailingStateV2|null=previous?{...previousState!,highestHigh:previous.highest_high??previous.highest_close,highWatermarkHighDate:previous.high_watermark_high_date??previous.high_watermark_date,highestCloseV2:previous.highest_close_v2??previous.highest_close,highWatermarkCloseDate:previous.high_watermark_close_date??previous.high_watermark_date,watermarkMode:previous.watermark_mode_v2==="close"?"close":"high",trailingStop:previous.trailing_stop_v2,initialRiskPerShare:previous.initial_risk_per_share_v2}:null;
  if(h.qty<=0){
   if(previousState)await db.prepare("DELETE FROM position_trailing_state WHERE ticker=?").bind(h.ticker).run();
   trailingByTicker.set(h.ticker,{state:null,resetReason:null,candidateChandelier:null,effectiveStop:null,technicalStop:null,previousStop:null});
   trailingV2ByTicker.set(h.ticker,{state:null,highestHigh:null,watermarkValue:null,watermarkMode:null,candidateChandelier:null,effectiveStop:null,previousStop:null,atrMultiplier:null,lotProtectiveStop:null,timeStopAdvisory:false,intradayStopBreachPossible:false,resetReason:null,changed:previousStateV2!==null});
   continue;
  }
  const md=marketData.get(h.ticker);
  if(!md){
   trailingByTicker.set(h.ticker,{state:previousState,resetReason:null,candidateChandelier:null,effectiveStop:previousState?.trailingStop??null,technicalStop:null,previousStop:previousState?.trailingStop??null});
   trailingV2ByTicker.set(h.ticker,{state:previousStateV2,highestHigh:previousStateV2?.highestHigh??null,watermarkValue:previousStateV2?(previousStateV2.watermarkMode==="high"?previousStateV2.highestHigh:previousStateV2.highestCloseV2):null,watermarkMode:previousStateV2?.watermarkMode??null,candidateChandelier:null,effectiveStop:previousStateV2?.trailingStop??null,previousStop:previousStateV2?.trailingStop??null,atrMultiplier:previousStateV2?.atrMultiplier??null,lotProtectiveStop:null,timeStopAdvisory:false,intradayStopBreachPossible:false,resetReason:null,changed:false});
   continue;
  }
  const ipoDiscoveryWithoutBracket=md.indicators.adaptive.mode==="ipo_early_stage"&&md.indicators.barsAvailable<5;
  // Keep the high-watermark history, but discard an unproven old stop so it
  // cannot be reactivated when this security later accumulates more candles.
  const trailingPrevious=ipoDiscoveryWithoutBracket&&previousState?{...previousState,trailingStop:null}:previousState;
  const splitRatio=md.splits.filter(split=>trailingPrevious&&split.date>trailingPrevious.lastCandleDate&&split.date<=md.date).reduce((ratio,split)=>ratio*split.ratio,1);
  const update=updateTrailingState({
   ticker:h.ticker,quantity:h.qty,averageCost:h.avg_cost,close:priceByTicker.get(h.ticker)!,atr14:md.indicators.atr14,
   technicalStop:ipoDiscoveryWithoutBracket?null:md.bracket.stopLoss,asOf:md.date,updatedAt:recordedAt,previous:trailingPrevious,
   atrMultiplier:previousState?.atrMultiplier??2.5,splitRatioSincePrevious:splitRatio,
  });
  trailingByTicker.set(h.ticker,{state:update.state,resetReason:update.resetReason,candidateChandelier:update.candidateChandelier,effectiveStop:update.effectiveStop,technicalStop:ipoDiscoveryWithoutBracket?null:md.bracket.stopLoss,previousStop:update.previousStop});
  const currentBracket=bracketByTicker.get(h.ticker)!;
  if(update.effectiveStop!==null&&(currentBracket.stopLoss===null||update.effectiveStop>currentBracket.stopLoss)){
   const last=priceByTicker.get(h.ticker)!;
   const risk=last-update.effectiveStop;
   bracketByTicker.set(h.ticker,{...currentBracket,stopLoss:update.effectiveStop,
    stopPctFromLast:(update.effectiveStop/last-1)*100,
    stopPctFromAverageCost:(update.effectiveStop/h.avg_cost-1)*100,
    riskReward1:risk>0&&currentBracket.takeProfit1!==null?(currentBracket.takeProfit1-last)/risk:currentBracket.riskReward1,
    riskReward2:risk>0&&currentBracket.takeProfit2!==null?(currentBracket.takeProfit2-last)/risk:currentBracket.riskReward2});
  }
  if(update.state&&update.changed){
   const t=update.state;
   await db.prepare("INSERT INTO position_trailing_state (ticker,quantity,average_cost,highest_close,high_watermark_date,trailing_stop,last_close,last_candle_date,atr_multiplier,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ticker) DO UPDATE SET quantity=excluded.quantity,average_cost=excluded.average_cost,highest_close=excluded.highest_close,high_watermark_date=excluded.high_watermark_date,trailing_stop=excluded.trailing_stop,last_close=excluded.last_close,last_candle_date=excluded.last_candle_date,atr_multiplier=excluded.atr_multiplier,updated_at=excluded.updated_at")
    .bind(t.ticker,t.quantity,t.averageCost,t.highestClose,t.highWatermarkDate,t.trailingStop,t.lastClose,t.lastCandleDate,t.atrMultiplier,t.updatedAt).run();
  }
  const v2Bracket=bracketV2ByTicker.get(h.ticker)!;
  const latestBuy=latestBuyByTicker.get(h.ticker.toUpperCase());
  const latestTrade=latestTradeByTicker.get(h.ticker.toUpperCase());
  const initialRisk=v2Bracket.stopLoss!==null?(h.avg_cost>v2Bracket.stopLoss?h.avg_cost-v2Bracket.stopLoss:priceByTicker.get(h.ticker)!-v2Bracket.stopLoss):null;
  const latestBuyDate=latestBuy&&Number.isFinite(Date.parse(latestBuy.ts))
   ?yahooCandleDate(Math.floor(Date.parse(latestBuy.ts)/1000),md.exchangeTimezone):null;
  const splitRatioSinceLatestBuy=latestBuyDate?md.splits.filter(split=>split.date>latestBuyDate&&split.date<=md.date).reduce((ratio,split)=>ratio*split.ratio,1):1;
  const latestLotEntryPrice=latestBuy?latestBuy.price/splitRatioSinceLatestBuy:h.avg_cost;
  const positionStart=positionStartDateByTicker.get(h.ticker.toUpperCase())??h.updated_at;
  const historySinceEntry=md.candles.filter(c=>c.date!==undefined&&c.date>=positionStart.slice(0,10));
  const historicalHighCandle=historySinceEntry.reduce<(typeof md.candles)[number]|null>((best,candle)=>!best||candle.high>best.high?candle:best,null);
  const historicalCloseCandle=historySinceEntry.reduce<(typeof md.candles)[number]|null>((best,candle)=>!best||candle.close>best.close?candle:best,null);
  const barsHeld=historySinceEntry.length||null;
  barsHeldByTicker.set(h.ticker,barsHeld);
  const updateV2=updateTrailingStateV2({ticker:h.ticker,quantity:h.qty,averageCost:h.avg_cost,close:priceByTicker.get(h.ticker)!,high:md.candles[md.candles.length-1].high,atr14:md.indicators.atr14,technicalStop:v2Bracket.stopLoss,asOf:md.date,updatedAt:recordedAt,previous:previousStateV2,historicalHighestHigh:historicalHighCandle?.high??null,historicalHighestHighDate:historicalHighCandle?.date??null,historicalHighestClose:historicalCloseCandle?.close??null,historicalHighestCloseDate:historicalCloseCandle?.date??null,initialRiskPerShare:initialRisk!==null&&Number.isFinite(initialRisk)&&initialRisk>0?initialRisk:null,tp1Filled:latestTrade?.side==="sell",newLotEntryPrice:latestLotEntryPrice,barsHeld,decisionScore:null,regularMarketPrice:md.regularMarketPrice,regularMarketTime:md.regularMarketTime,nowEpochMs:Date.now(),splitRatioSincePrevious:splitRatio,currency:h.currency as "USD"|"MYR",assetType:h.asset_type as "equity"|"etf",market:classifyTickMarket(h.currency as "USD"|"MYR",md.exchangeName,md.fullExchangeName)});
  trailingV2ByTicker.set(h.ticker,updateV2);
  if(levelsAuthorityByTicker.get(h.ticker)==="v2"){
   const current=bracketByTicker.get(h.ticker)!;
   const v2=bracketV2ByTicker.get(h.ticker)!;
   bracketByTicker.set(h.ticker,v2BracketAsLegacy(current,v2,priceByTicker.get(h.ticker)!,{
    highestHigh:updateV2.highestHigh??updateV2.state?.highestHigh??0,
    highWatermarkHighDate:updateV2.state?.highWatermarkHighDate??md.date,
    watermarkMode:updateV2.watermarkMode??"high",
    watermarkValue:updateV2.watermarkValue??updateV2.highestHigh??0,
    candidateChandelier:updateV2.candidateChandelier,effectiveStop:updateV2.effectiveStop,
    previousStop:updateV2.previousStop,atrMultiplier:updateV2.atrMultiplier,
    lotProtectiveStop:updateV2.lotProtectiveStop,timeStopAdvisory:updateV2.timeStopAdvisory,
    intradayStopBreachPossible:updateV2.intradayStopBreachPossible,resetReason:updateV2.resetReason,
   },h.avg_cost));
  }
  if(updateV2.state&&updateV2.changed){
   await db.prepare("UPDATE position_trailing_state SET highest_high=?,high_watermark_high_date=?,highest_close_v2=?,high_watermark_close_date=?,watermark_mode_v2=?,trailing_stop_v2=?,initial_risk_per_share_v2=? WHERE ticker=?").bind(updateV2.state.highestHigh,updateV2.state.highWatermarkHighDate,updateV2.state.highestCloseV2,updateV2.state.highWatermarkCloseDate,updateV2.state.watermarkMode,updateV2.state.trailingStop,updateV2.state.initialRiskPerShare,h.ticker).run();
  }
 }
 // Apply the persisted/effective stop even when this report has no new candle,
 // then refresh the read-only advisor and monitoring snapshot with that stop.
 for(const h of rows){
  const t=trailingByTicker.get(h.ticker);
  const b=bracketByTicker.get(h.ticker)!;
  const currentMarket=marketData.get(h.ticker);
  const ipoDiscoveryWithoutBracket=currentMarket?.indicators.adaptive.mode==="ipo_early_stage"&&(currentMarket?.indicators.barsAvailable??0)<5;
  if(!ipoDiscoveryWithoutBracket&&t?.effectiveStop!==null&&t?.effectiveStop!==undefined&&(b.stopLoss===null||t.effectiveStop>b.stopLoss)){
   const last=priceByTicker.get(h.ticker);
   if(last!==null&&last!==undefined&&last>0){
    const risk=last-t.effectiveStop;
    bracketByTicker.set(h.ticker,{...b,stopLoss:t.effectiveStop,stopPctFromLast:(t.effectiveStop/last-1)*100,stopPctFromAverageCost:(t.effectiveStop/h.avg_cost-1)*100,
     riskReward1:risk>0&&b.takeProfit1!==null?(b.takeProfit1-last)/risk:b.riskReward1,
     riskReward2:risk>0&&b.takeProfit2!==null?(b.takeProfit2-last)/risk:b.riskReward2});
   }
  }
  const effective=bracketByTicker.get(h.ticker)!;
  const md=marketData.get(h.ticker);
  managementByTicker.set(h.ticker,advisePosition({assetType:h.asset_type as "equity"|"etf"|"mmf",quantity:h.qty,averageCost:h.avg_cost,last:priceByTicker.get(h.ticker)??null,atr14:md?.indicators.adaptive.atr??md?.indicators.atr14??null,
   stopLoss:effective.stopLoss,takeProfit1:effective.takeProfit1,takeProfit2:effective.takeProfit2,stopAboveCost:effective.stopLoss!==null&&effective.stopLoss>h.avg_cost,bracketStatus:effective.status,signal:md?.indicators.signal.label??null,rsi14:md?.indicators.adaptive.rsi??md?.indicators.rsi14??null,
   analysisMode:md?.indicators.adaptive.mode??effective.analysisMode,confidence:md?.indicators.adaptive.confidence??effective.confidence,barsAvailable:md?.indicators.barsAvailable??effective.barsAvailable,
   atrPeriod:md?.indicators.adaptive.atrPeriod??effective.atrPeriod,rsiPeriod:md?.indicators.adaptive.rsiPeriod??null,swingPeriod:md?.indicators.adaptive.swingPeriod??effective.swingPeriod,
   anchoredVwap:md?.indicators.adaptive.anchoredVwap??null,
   aboveVwapSessions:md?.indicators.adaptive.aboveVwapSessions??null,
   higherSwingLow:md?.indicators.adaptive.higherSwingLow??null}));
 }
 // Keep the first valid TP ladder recorded after the latest purchase. A sell
 // does not reset the thesis; a new buy starts a new position tranche/anchor.
 for(const h of rows){
  if(!marketData.has(h.ticker))continue;
  // Imported positions may have no transaction ledger; use their creation/update
  // timestamp as the anchor boundary instead of reviving an older closed cycle.
  const anchorSince=latestBuyByTicker.get(h.ticker.toUpperCase())?.ts??h.updated_at;
  // Replay this purchase cycle's valid target snapshots in date order.
  // Each update may raise the ladder, but an incoherent pair is never accepted.
  const authority=levelsAuthorityByTicker.get(h.ticker)??"v1";
  const anchorRows=await db.prepare("SELECT as_of_date,take_profit1,take_profit2 FROM position_monitoring_history WHERE ticker=? AND recorded_at>=? AND levels_authority=? AND take_profit1 IS NOT NULL AND take_profit2 IS NOT NULL ORDER BY as_of_date ASC")
   .bind(h.ticker,anchorSince,authority).all<{as_of_date:string;take_profit1:number;take_profit2:number}>();
  let anchor:{asOfDate:string;takeProfit1:number;takeProfit2:number}|null=null;
  for(const row of anchorRows.results??[]){
   if(!anchor){
    if(row.take_profit1>0&&row.take_profit2>row.take_profit1)anchor={asOfDate:row.as_of_date,takeProfit1:row.take_profit1,takeProfit2:row.take_profit2};
    continue;
   }
   const raised=calculateAnchoredTargets(anchor,null,null,"",{takeProfit1:row.take_profit1,takeProfit2:row.take_profit2});
   if(raised)anchor={...anchor,takeProfit1:raised.takeProfit1,takeProfit2:raised.takeProfit2};
  }
  if(!anchor)continue;
  const current=bracketByTicker.get(h.ticker)!;
  const anchored=calculateAnchoredTargets(
   anchor,priceByTicker.get(h.ticker)??null,current.stopLoss,current.note,
   {takeProfit1:current.takeProfit1,takeProfit2:current.takeProfit2},
  );
  if(anchored){
   bracketByTicker.set(h.ticker,{...current,...anchored});
   if(levelsAuthorityByTicker.get(h.ticker)==="v2"){
    const v2=bracketV2ByTicker.get(h.ticker)!;
    const targetChanged=anchored.takeProfit1!==v2.takeProfit1||anchored.takeProfit2!==v2.takeProfit2;
    bracketV2ByTicker.set(h.ticker,{...v2,takeProfit1:anchored.takeProfit1,takeProfit2:anchored.takeProfit2,
     riskReward1:anchored.riskReward1,riskReward2:anchored.riskReward2,
     breakevenWinRateGross:anchored.riskReward1!==null?1/(1+anchored.riskReward1):null,
     ...(targetChanged?{breakevenWinRateNet:null,feeEstimateComplete:false,feeNote:"Fee-adjusted breakeven is withheld after the monotonic target anchor changes the structural target."}:{})});
   }
  }
 }
 // Refresh management after applying the final monotonic target ladder. This keeps
 // status, action labels and the persisted monitoring snapshot aligned with the
 // same anchored targets shown in the report. Stop calculations remain separate.
 for(const h of rows){
  const effective=bracketByTicker.get(h.ticker)!;
  const md=marketData.get(h.ticker);
  managementByTicker.set(h.ticker,advisePosition({
   assetType:h.asset_type as "equity"|"etf"|"mmf",quantity:h.qty,averageCost:h.avg_cost,
   last:priceByTicker.get(h.ticker)??null,atr14:md?.indicators.adaptive.atr??md?.indicators.atr14??null,
   stopLoss:effective.stopLoss,takeProfit1:effective.takeProfit1,takeProfit2:effective.takeProfit2,
   stopAboveCost:effective.stopLoss!==null&&effective.stopLoss>h.avg_cost,bracketStatus:effective.status,
   signal:md?.indicators.signal.label??null,rsi14:md?.indicators.adaptive.rsi??md?.indicators.rsi14??null,
   analysisMode:md?.indicators.adaptive.mode??effective.analysisMode,confidence:md?.indicators.adaptive.confidence??effective.confidence,
   barsAvailable:md?.indicators.barsAvailable??effective.barsAvailable,atrPeriod:md?.indicators.adaptive.atrPeriod??effective.atrPeriod,
   rsiPeriod:md?.indicators.adaptive.rsiPeriod??null,swingPeriod:md?.indicators.adaptive.swingPeriod??effective.swingPeriod,
   anchoredVwap:md?.indicators.adaptive.anchoredVwap??null,
   aboveVwapSessions:md?.indicators.adaptive.aboveVwapSessions??null,
   higherSwingLow:md?.indicators.adaptive.higherSwingLow??null,
  }));
 }
 // Only dated Yahoo market observations belong in daily candle history.
 // A later valid observation replaces an earlier incomplete record for that candle.
 const snapshotRows=rows.filter(h=>marketData.has(h.ticker));
 if(snapshotRows.length) await db.batch(snapshotRows.map(h=>{
  const md=marketData.get(h.ticker)!;
  const b=bracketByTicker.get(h.ticker)!;
  const a=managementByTicker.get(h.ticker)!;
  return db.prepare("INSERT INTO position_monitoring_history (ticker,as_of_date,recorded_at,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,atr14,rsi14,signal,stop_distance_atr,levels_authority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ticker,as_of_date) DO UPDATE SET recorded_at=excluded.recorded_at,close_price=excluded.close_price,status=excluded.status,stop_loss=excluded.stop_loss,take_profit1=excluded.take_profit1,take_profit2=excluded.take_profit2,gain_lock_floor=excluded.gain_lock_floor,atr14=excluded.atr14,rsi14=excluded.rsi14,signal=excluded.signal,stop_distance_atr=excluded.stop_distance_atr,levels_authority=excluded.levels_authority")
   .bind(h.ticker,md.date,recordedAt,priceByTicker.get(h.ticker)??null,a.status,b.stopLoss,b.takeProfit1,b.takeProfit2,b.profitLockLevel,md.indicators.atr14,md.indicators.rsi14,md.indicators.signal.label,a.stopDistanceAtr,levelsAuthorityByTicker.get(h.ticker)??"v1");
 }));

 const cashRows=await db.prepare("SELECT currency,COALESCE(SUM(amount),0) AS amount FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";amount:number}>();
 const cashMap=new Map((cashRows.results??[]).map(x=>[x.currency,x.amount]));
 await db.prepare("DELETE FROM settings WHERE key GLOB 'exit_policy_*'").run();
 const computedReport=computeReport({
  generatedAt:recordedAt,
  usdMyrRate:reportFx?.rate??null,
  positions:rows.map(h=>{
   const market=marketData.get(h.ticker);
   const finalBracket=bracketByTicker.get(h.ticker)!;
   const featuresV2=market?calculateV2Features({
    indicators:market.indicatorsV2,regime:market.regime.regime,
    stopLoss:finalBracket.stopLoss,riskReward1:finalBracket.riskReward1,
   }):null;
   return {
    ticker:h.ticker,name:h.name,currency:h.currency as "USD"|"MYR",qty:h.qty,avgCost:h.avg_cost,
    marketPrice:priceByTicker.get(h.ticker)??null,
    assetType:h.asset_type as "equity"|"etf"|"mmf",
    source:market?(market.source==="cache"?"cache":"yahoo"):priceByTicker.get(h.ticker)!==null?"manual":"unavailable",
    fetchStatus:fetchStatusByTicker.get(h.ticker)??"not_attempted",
    asOf:market?.date??null,
    exchangeTimezone:market?.exchangeTimezone??null,
    bracket:finalBracket,
    bracketV2:bracketV2ByTicker.get(h.ticker)??null,
    levelsAuthority:levelsAuthorityByTicker.get(h.ticker)??"v1",
    trailingV2:(()=>{const t=trailingV2ByTicker.get(h.ticker);return t?.state?{highestHigh:t.state.highestHigh,highWatermarkHighDate:t.state.highWatermarkHighDate,watermarkMode:t.watermarkMode??"high",watermarkValue:t.watermarkValue??t.state.highestHigh,candidateChandelier:t.candidateChandelier,effectiveStop:t.effectiveStop,previousStop:t.previousStop,atrMultiplier:t.atrMultiplier,lotProtectiveStop:t.lotProtectiveStop,timeStopAdvisory:t.timeStopAdvisory,intradayStopBreachPossible:t.intradayStopBreachPossible,resetReason:t.resetReason}:null})(),
    indicators:market?.indicators??null,
    indicatorsV2:market?.indicatorsV2??null,
    regime:market?.regime??null,
    benchmarkSymbol:market?.benchmarkSymbol??null,
    benchmarkAsOf:market?.benchmarkAsOf??null,
    featuresV2,
    trailing:(()=>{const t=trailingByTicker.get(h.ticker);return t?.state?{highestClose:t.state.highestClose,highWatermarkDate:t.state.highWatermarkDate,chandelierCandidate:t.candidateChandelier,effectiveStop:t.effectiveStop,technicalStop:t.technicalStop,previousStop:t.previousStop,atrMultiplier:t.state.atrMultiplier,resetReason:t.resetReason}:null})(),
    volatilityClass:h.vol_class as "low"|"normal"|"high",
    tp1AlreadyFilled:latestTradeByTicker.get(h.ticker.toUpperCase())?.side==="sell",
    instrumentConfig:configByTicker.get(h.ticker.toUpperCase())??defaultInstrumentConfig({ticker:h.ticker,assetType:h.asset_type as "equity"|"etf"|"mmf",currency:h.currency as "USD"|"MYR"}),
   };
  }),
  cash:[
   {currency:"USD",amount:cashMap.get("USD")??0},
   {currency:"MYR",amount:cashMap.get("MYR")??0},
  ],
  trades:transactions.results??[],
 });
 const newsContext=options.newsLoader?await options.newsLoader(computedReport).catch(()=>null):await loadCachedPortfolioNews(computedReport,cache).then(cached=>applyCachedPortfolioNewsClassifications(cached,db)).catch(()=>null);
 // Persist the v1 news overlay during every report refresh (including the weekday cron),
 // not only when an AI chat request happens. This is measurement-only and never changes v1 action labels.
 const v1NewsDecisionByTicker=new Map(newsContext?buildNewsAwarePortfolioDecision(
  computedReport,newsContext,reportFx?{rate:reportFx.rate,asOf:reportFx.asOf}:null,
 ).positions.map(position=>[position.ticker.toUpperCase(),position.decision]):[]);
 const newsFindingsByTicker=new Map((newsContext?.positions??[]).map(item=>[item.ticker.toUpperCase(),summarizeNewsFindings(item,newsContext!.retrievedAt)]));
 // Build historical MYR return series from the already cached position, benchmark and FX candles.
 // Historical FX is read from KV only; this adds no Yahoo request and never substitutes today's FX for history.
 const fxHistory=await getCachedYahooDailyData("MYR=X",cache);
 const fxHistoryLatest=fxHistory?.candles[fxHistory.candles.length-1];
 const fxHistoryAsOf=fxHistoryLatest?yahooCandleDate(fxHistoryLatest.timestamp,fxHistory?.exchangeTimezone??null):null;
 const fxHistoryAvailable=reportFx!==null&&fxHistory?.currency==="MYR"&&fxHistoryAsOf===reportFx.asOf;
 const combinedMarketValueByTicker=new Map(computedReport.combinedPortfolio.positions.map(position=>[position.ticker,position.marketValueMyr]));
 const riskV2Positions:RiskV2PositionInput[]=computedReport.positions
  .filter(position=>position.assetType!=="mmf"&&position.portfolio.quantity>0)
  .map(position=>{
   const md=marketData.get(position.portfolio.ticker);
   const fresh=position.freshness.status==="fresh"&&md!==undefined;
   const prices=(md?.candles??[]).map(candle=>({date:yahooCandleDate(candle.timestamp,md?.exchangeTimezone??null),close:candle.close}));
   const nativeReturns=fresh?buildRiskV2Returns(prices):[];
   const localFxPoints=fxHistoryAvailable&&md&&position.portfolio.currency==="USD"
    ?fxHistory!.candles.map(candle=>({date:yahooCandleDate(candle.timestamp,md.exchangeTimezone),myrPerUsd:candle.close}))
    :null;
   const returnsMyr=!fresh?[]:position.portfolio.currency==="USD"
    ?(localFxPoints?buildRiskV2Returns(prices,localFxPoints):[])
    :buildRiskV2Returns(prices);
   const fx=position.portfolio.currency==="MYR"?1:reportFx?.rate??null;
   const current=position.portfolio.marketPrice,stop=position.bracket.stopLoss;
   const stopExposureMyr=fresh&&current!==null&&stop!==null&&Number.isFinite(current)&&Number.isFinite(stop)&&current>stop&&fx!==null&&Number.isFinite(fx)&&fx>0
    ?(current-stop)*position.portfolio.quantity*fx:null;
   return {ticker:position.portfolio.ticker,currency:position.portfolio.currency,
    marketValueMyr:combinedMarketValueByTicker.get(position.portfolio.ticker)??null,
    returnsMyr,nativeReturns,stopExposureMyr};
  });
 const riskV2Benchmarks:RiskV2BenchmarkInput[]=[...benchmarkDataByCurrency.entries()].flatMap(([currency,data])=>{
  if(currency!=="USD"&&currency!=="MYR")return [];
  const currencyDates=computedReport.positions.filter(position=>position.portfolio.currency===currency&&position.asOf!==null)
   .map(position=>position.asOf!).sort();
  const latestPositionDate=currencyDates[currencyDates.length-1];
  const benchmarkAgeDays=data.asOf&&latestPositionDate
   ?Math.abs(Date.parse(latestPositionDate+"T00:00:00Z")-Date.parse(data.asOf+"T00:00:00Z"))/86400000
   :Infinity;
  const returns=benchmarkAgeDays<=3?buildRiskV2Returns(data.candles.map(candle=>({
   date:yahooCandleDate(candle.timestamp,data.exchangeTimezone),close:candle.close,
  }))):[];
  return [{currency,returns}];
 });
 const riskDates=computedReport.positions.flatMap(position=>position.asOf?[position.asOf]:[]).sort();
 const riskV2AsOfDate=riskDates[riskDates.length-1]??recordedAt.slice(0,10);
 const riskIncludedValueMyr=riskV2Positions.every(position=>position.marketValueMyr!==null)
  ?riskV2Positions.reduce((sum,position)=>sum+(position.marketValueMyr??0),0):null;
 const usdPositionValues=computedReport.combinedPortfolio.positions.filter(position=>position.currency==="USD").map(position=>position.marketValueMyr);
 const usdCashAmount=cashMap.get("USD")??0;
 const hasUsdExposure=usdPositionValues.length>0||usdCashAmount>0;
 const usdExposureMyr=!hasUsdExposure?0:
  computedReport.combinedPortfolio.valuationComplete&&reportFx!==null&&usdPositionValues.every(value=>value!==null)
   ?usdPositionValues.reduce((sum,value)=>sum+(value??0),0)+usdCashAmount*reportFx.rate:null;
 computedReport.portfolioRiskV2=calculatePortfolioRiskV2({
  asOfDate:riskV2AsOfDate,totalNavMyr:computedReport.combinedPortfolio.totalValueMyr,
  investedValueMyr:riskIncludedValueMyr,usdExposureMyr,
  fxAvailable:fxHistoryAvailable,positions:riskV2Positions,benchmarks:riskV2Benchmarks,
  clusterStopExposureCapPct:2.5,
 });
 const v1ManagementByTicker=new Map(managementByTicker);
 {
 // Decision Engine v2 is the standard decision path. Its journal rows are written alongside the v1 measurement rows.
 const decisionEligiblePositions=computedReport.positions.filter(position=>
  position.assetType!=="mmf"&&(position.source==="yahoo"||position.source==="cache")&&position.asOf!==null&&position.portfolio.quantity>0);
 const previousDecisionResults=await Promise.all(decisionEligiblePositions.map(async position=>{
  const asOf=position.asOf!;
  const result=await db.prepare("SELECT action,score,as_of_date,features_json,gates_json FROM decision_journal WHERE ticker=? AND policy_version='decision_v2.0' AND as_of_date<? ORDER BY as_of_date DESC LIMIT 2")
   .bind(position.portfolio.ticker,asOf).all<{action:string;score:number|null;as_of_date:string;features_json:string|null;gates_json:string|null}>();
  const rows=result.results??[];
  const history:DecisionHistory[]=rows.flatMap(row=>{
   const allowed:ActionV2[]=["ADD_CANDIDATE","HOLD","HOLD_NO_ADD","WATCH","TRIM_REVIEW","REDUCE_RISK","EXIT_REVIEW","WAIT","WAIT_DATA"];
   if(!allowed.includes(row.action as ActionV2))return [];
   let entryQualityMet=false;
   try{entryQualityMet=JSON.parse(row.features_json??"{}").entryQualityMet===true;}catch{/* malformed historical evidence is not trusted */}
   let hasActiveGate=false;
   try{const gates=JSON.parse(row.gates_json??"[]");hasActiveGate=Array.isArray(gates)&&gates.length>0;}catch{/* malformed gate history is treated as active */hasActiveGate=true;}
   return [{action:row.action as ActionV2,score:row.score,asOfDate:row.as_of_date,entryQualityMet,hasActiveGate}];
  });
  let previousResearch:PreviousResearchSnapshot|null=null;
  const latest=rows[0];
  const validJournalActions:ActionV2[]=["ADD_CANDIDATE","HOLD","HOLD_NO_ADD","WATCH","TRIM_REVIEW","REDUCE_RISK","EXIT_REVIEW","WAIT","WAIT_DATA"];
  if(latest&&validJournalActions.includes(latest.action as ActionV2)){
   try{
    const features=JSON.parse(latest.features_json??"{}");
    const gates=JSON.parse(latest.gates_json??"[]");
    if(Array.isArray(gates)){
     previousResearch={
      action:latest.action,asOfDate:latest.as_of_date,
      gates:gates.filter((value):value is string=>typeof value==="string"),
      driverEvidenceAvailable:Array.isArray(features.drivers),
      driverKeys:Array.isArray(features.drivers)?features.drivers.flatMap((driver:unknown)=>
       driver&&typeof driver==="object"&&"key" in driver&&typeof driver.key==="string"?[driver.key]:[]):[],
      counterEvidenceAvailable:Array.isArray(features.counterEvidence),
      counterEvidenceKeys:Array.isArray(features.counterEvidence)?features.counterEvidence.flatMap((item:unknown)=>
       item&&typeof item==="object"&&"key" in item&&typeof item.key==="string"?[item.key]:[]):[],
      drivers:Array.isArray(features.drivers)?features.drivers.flatMap((driver:unknown)=>
       driver&&typeof driver==="object"&&"key" in driver&&typeof driver.key==="string"
        ?[{key:driver.key,contribution:"contribution" in driver&&typeof driver.contribution==="number"&&Number.isFinite(driver.contribution)?driver.contribution:null}]:[]):[],
     };
    }
   }catch{/* malformed historical research context is not trusted */}
  }
  return [position.portfolio.ticker,{history,research:previousResearch}] as const;
 }));
 const previousDecisionByTicker=new Map(previousDecisionResults.map(([ticker,value])=>[ticker,value.history] as const));
 const previousResearchByTicker=new Map(previousDecisionResults.map(([ticker,value])=>[ticker,value.research] as const));
 const combinedWeightByTicker=new Map(computedReport.combinedPortfolio.positions.map(item=>[item.ticker,item.weightPct]));
 const navMyr=computedReport.combinedPortfolio.totalValueMyr;
 const combinedNavComplete=computedReport.combinedPortfolio.valuationComplete&&navMyr!==null;
 const riskExposureRows=computedReport.positions.filter(position=>position.assetType!=="mmf"&&position.portfolio.quantity>0).map(position=>{
  const price=position.portfolio.marketPrice,stop=position.bracket.stopLoss;
  const fx=position.portfolio.currency==="MYR"?1:computedReport.combinedPortfolio.usdMyrRate;
  if(position.freshness.status!=="fresh"||price===null||stop===null||!Number.isFinite(price)||!Number.isFinite(stop)||price<=stop||
     fx===null||!Number.isFinite(fx)||fx<=0)return {ticker:position.portfolio.ticker,exposureMyr:null as number|null};
  return {ticker:position.portfolio.ticker,exposureMyr:(price-stop)*position.portfolio.quantity*fx};
 });
 const aggregateStopExposureComplete=combinedNavComplete&&riskExposureRows.every(item=>item.exposureMyr!==null);
 const aggregateStopExposureMyr=aggregateStopExposureComplete
  ?riskExposureRows.reduce((sum,item)=>sum+(item.exposureMyr??0),0):null;
 const aggregateStopExposurePct=aggregateStopExposureMyr!==null&&navMyr!==null&&navMyr>0
  ?aggregateStopExposureMyr/navMyr*100:null;
 const rankedStopRisk=riskExposureRows.filter(item=>item.exposureMyr!==null&&item.exposureMyr>0)
  .slice().sort((a,b)=>(b.exposureMyr??0)-(a.exposureMyr??0));
 const riskRankByTicker=new Map(rankedStopRisk.map((item,index)=>[item.ticker,index+1]));
 const decisionFeaturesByTicker=new Map<string,ReturnType<typeof calculateV2Features>|null>();
 for(const position of computedReport.positions){
  if(position.assetType==="mmf"||!position.asOf||(position.source!=="yahoo"&&position.source!=="cache")||position.portfolio.quantity<=0){
   position.decisionV2=null;
   position.researchArtifact=null;
   continue;
  }
  const currentWeight=combinedWeightByTicker.get(position.portfolio.ticker)??null;
  const currentValueMyr=navMyr!==null&&currentWeight!==null?navMyr*currentWeight/100:null;
  const fxToMyr=position.portfolio.currency==="MYR"?1:computedReport.combinedPortfolio.usdMyrRate;
  const priceMyr=position.portfolio.marketPrice!==null&&fxToMyr!==null?position.portfolio.marketPrice*fxToMyr:null;
  const additionalQuantity=position.sizing?.status==="ready"?position.sizing.recommendedAdditionalQuantity:null;
  const projectedCombinedWeightPct=navMyr!==null&&navMyr>0&&currentValueMyr!==null&&priceMyr!==null&&
   additionalQuantity!==null&&additionalQuantity>0?((currentValueMyr+priceMyr*additionalQuantity)/navMyr)*100:null;
  const v2Stop=position.bracket.stopLoss;
  const additionalStopLossMyr=position.portfolio.marketPrice!==null&&v2Stop!==null&&
   additionalQuantity!==null&&additionalQuantity>0&&fxToMyr!==null
    ?Math.max(0,position.portfolio.marketPrice-v2Stop)*additionalQuantity*fxToMyr:null;
  const projectedStopExposurePct=navMyr!==null&&navMyr>0&&aggregateStopExposureMyr!==null&&additionalStopLossMyr!==null
   ?((aggregateStopExposureMyr+additionalStopLossMyr)/navMyr)*100:null;
  const decisionFeatures=position.indicatorsV2?calculateV2Features({indicators:position.indicatorsV2,regime:position.regime?.regime??"UNKNOWN",stopLoss:position.bracket.stopLoss,riskReward1:position.bracket.riskReward1}):null;
  decisionFeaturesByTicker.set(position.portfolio.ticker,decisionFeatures);
  const tickerNewsFinding=newsFindingsByTicker.get(position.portfolio.ticker.toUpperCase());
  position.decisionV2=decidePosition({
   ticker:position.portfolio.ticker,asOfDate:position.asOf,quantity:position.portfolio.quantity,
   close:position.portfolio.marketPrice,stopLoss:position.bracket.stopLoss,
   freshness:position.freshness.status==="fresh"?"fresh":position.freshness.status==="stale"?"stale":"unknown",
   managementStatus:position.management.status,
   analysisMode:position.indicators?.adaptive.mode??position.bracket.analysisMode,
   barsAvailable:position.indicatorsV2?.barsAvailable??position.indicators?.barsAvailable??0,
   strategy:position.instrumentConfig.strategy,
   regime:position.regime?.regime??"UNKNOWN",
   indicators:position.indicatorsV2,features:decisionFeatures,bracketV2:position.bracketV2,
   combinedNavComplete,combinedWeightPct:currentWeight,
   aggregateStopExposurePct,
   projectedAddQuantity:additionalQuantity,
   projectedCombinedWeightPct,
   projectedStopExposurePct,
   riskContributionRank:riskRankByTicker.get(position.portfolio.ticker)??null,
   nextEventDate:position.instrumentConfig.nextEventDate,
   negativeMaterialNews:tickerNewsFinding?.status==="checked"?tickerNewsFinding.negativeMaterialNews:null,
   negativeNewsTone:tickerNewsFinding?.negativeTone??false,
   barsHeld:barsHeldByTicker.get(position.portfolio.ticker)??null,
   positionReturnAtr:position.portfolio.marketPrice!==null&&position.indicatorsV2?.atr14!==null&&position.indicatorsV2?.atr14!==undefined&&position.indicatorsV2.atr14>0
    ?(position.portfolio.marketPrice-position.portfolio.averageCost)/position.indicatorsV2.atr14:null,
   previousDecisions:previousDecisionByTicker.get(position.portfolio.ticker)??[],
  });
  position.researchArtifact=buildResearchArtifact({
   ticker:position.portfolio.ticker,currency:position.portfolio.currency,strategy:position.instrumentConfig.strategy,
   regime:position.regime?.regime??"UNKNOWN",source:position.source,asOf:position.asOf,
   freshness:position.freshness.status,evidence:position.evidence,decision:position.decisionV2!,
   combinedWeightPct:currentWeight,
   negativeMaterialNews:tickerNewsFinding?.status==="checked"?tickerNewsFinding.negativeMaterialNews:null,
   negativeNewsTone:tickerNewsFinding?.negativeTone??false,
   nextEventDate:position.instrumentConfig.nextEventDate,
   newsAssessment:tickerNewsFinding?{status:tickerNewsFinding.status,signal:tickerNewsFinding.signal,checkedAt:tickerNewsFinding.checkedAt,note:tickerNewsFinding.note}:undefined,
   previous:previousResearchByTicker.get(position.portfolio.ticker)??null,
  });
 }
 computedReport.actionQueue=buildDecisionActionQueue(computedReport.positions.flatMap(position=>{
  const decision=position.decisionV2;
  if(!decision)return [];
  const close=position.portfolio.marketPrice,stop=position.bracket.stopLoss,atr=position.indicatorsV2?.atr14;
  return [{
   ticker:position.portfolio.ticker,decision,
   stopBreached:position.management.status==="stop_breached",
   stopWithinHalfAtr:close!==null&&stop!==null&&atr!==null&&atr!==undefined&&atr>0&&close>stop&&close-stop<=0.5*atr,
   concentrationOver25:(combinedWeightByTicker.get(position.portfolio.ticker)??0)>25,
   tpPlanPending:position.management.status==="tp1_reached"||position.management.status==="tp2_reached",
   riskContributionRank:riskRankByTicker.get(position.portfolio.ticker)??null,
   staleData:position.freshness.status!=="fresh",
  }];
 }));
 const riskV2RankByTicker=new Map((computedReport.portfolioRiskV2?.status==="ready"
  ?computedReport.portfolioRiskV2.positions.filter(position=>position.shareOfPortfolioRiskPct!==null&&position.shareOfPortfolioRiskPct>0)
   .slice().sort((a,b)=>(b.shareOfPortfolioRiskPct??0)-(a.shareOfPortfolioRiskPct??0))
  :[]).map((position,index)=>[position.ticker,index+1] as const));
 computedReport.portfolioRiskV2ActionQueue=computedReport.portfolioRiskV2?.status==="ready"
  ?buildDecisionActionQueue(computedReport.positions.flatMap(position=>{
   const decision=position.decisionV2;
   if(!decision)return [];
   const close=position.portfolio.marketPrice,stop=position.bracket.stopLoss,atr=position.indicatorsV2?.atr14;
   return [{
    ticker:position.portfolio.ticker,decision,
    stopBreached:position.management.status==="stop_breached",
    stopWithinHalfAtr:close!==null&&stop!==null&&atr!==null&&atr!==undefined&&atr>0&&close>stop&&close-stop<=0.5*atr,
    concentrationOver25:(combinedWeightByTicker.get(position.portfolio.ticker)??0)>25,
    tpPlanPending:position.management.status==="tp1_reached"||position.management.status==="tp2_reached",
    riskContributionRank:riskV2RankByTicker.get(position.portfolio.ticker)??null,
    staleData:position.freshness.status!=="fresh",
   }];
  }))
  :null;
 {
 try{
  const accountingAsOfDate=recordedAt.slice(0,10);
  const fifoAsOfDate=riskV2AsOfDate;
  const [dividendRows,historyRows,externalFlowRows,dividendCashRows]=await Promise.all([
   db.prepare("SELECT ticker,currency,gross_amount,tax_amount,net_amount,pay_date FROM dividends WHERE pay_date<=? ORDER BY pay_date,ticker")
    .bind(accountingAsOfDate).all<{ticker:string;currency:"USD"|"MYR";gross_amount:number;tax_amount:number;net_amount:number;pay_date:string}>(),
   db.prepare("SELECT currency,snapshot_date,recorded_at,total_value,net_external_flow,completeness FROM portfolio_value_history WHERE snapshot_date>=date(?,'-365 day') AND snapshot_date<=? ORDER BY currency,snapshot_date")
    .bind(accountingAsOfDate,accountingAsOfDate).all<{currency:"USD"|"MYR";snapshot_date:string;recorded_at:string;total_value:number|null;net_external_flow:number;completeness:"complete"|"incomplete"|"manual_data"}>(),
   db.prepare("SELECT currency,substr(ts,1,10) AS date,ts AS timestamp,amount FROM cash_movements WHERE movement_type IN ('opening_balance','deposit','withdrawal','adjustment') AND substr(ts,1,10)>=date(?,'-365 day') AND substr(ts,1,10)<=? ORDER BY ts")
    .bind(accountingAsOfDate,accountingAsOfDate).all<{currency:"USD"|"MYR";date:string;timestamp:string;amount:number}>(),
   db.prepare("SELECT currency,SUM(amount) AS amount FROM cash_movements WHERE movement_type='dividend' AND substr(ts,1,10)<=? GROUP BY currency")
    .bind(accountingAsOfDate).all<{currency:"USD"|"MYR";amount:number}>(),
  ]);
  const dividendSummary=aggregateDividendIncomeV2((dividendRows.results??[]).map(row=>({
   ticker:row.ticker,currency:row.currency,grossAmount:row.gross_amount,taxAmount:row.tax_amount,
   netAmount:row.net_amount,payDate:row.pay_date,
  })),fifoAsOfDate);
  const dividendByTicker=new Map(dividendSummary.byTicker.map(row=>[row.currency+":"+row.ticker,row]));
  const accountingPositions=computedReport.positions.map(position=>{
   const ticker=position.portfolio.ticker,currency=position.portfolio.currency;
   const tradeRows=(transactions.results??[]).filter(trade=>trade.ticker===ticker).map(trade=>({
    id:trade.id,ticker:trade.ticker,side:trade.side,qty:trade.qty,price:trade.price,fee:trade.fee,
    ts:trade.ts,currency:trade.currency??currency,usdMyrRate:trade.usd_myr_rate??null,
   }));
   const md=marketData.get(ticker);
   const fifo=replayFifoTradesV2({
    ticker,currency,asOfDate:fifoAsOfDate,currentQuantity:position.portfolio.quantity,
    currentPrice:position.portfolio.marketPrice,currentFxRate:reportFx?.rate??null,
    trades:tradeRows,splits:md?.splits??[],
   });
   const dividend=dividendByTicker.get(currency+":"+ticker);
   const dividendIncomeNative=dividend?.netAmount??0;
   const totalPriceEffectMyr=fifo.realizedPriceEffectMyr!==null&&fifo.unrealizedPriceEffectMyr!==null
    ?fifo.realizedPriceEffectMyr+fifo.unrealizedPriceEffectMyr:null;
   const totalFxEffectMyr=fifo.realizedFxEffectMyr!==null&&fifo.unrealizedFxEffectMyr!==null
    ?fifo.realizedFxEffectMyr+fifo.unrealizedFxEffectMyr:null;
   return {
    ticker,currency,fifoQuantityReconciled:fifo.historyComplete,
    fifoRealizedPnlNative:fifo.realizedPnlNative,fifoUnrealizedPnlNative:fifo.unrealizedPnlNative,
    fifoTotalReturnPnlNative:fifo.totalReturnPnlNative===null?null:fifo.totalReturnPnlNative+dividendIncomeNative,
    dividendGrossNative:dividend?.grossAmount??0,dividendTaxNative:dividend?.taxAmount??0,dividendIncomeNative,
    splitAdjustedTradeCount:fifo.splitAdjustedTradeCount,fxEffectAvailable:fifo.fxEffectAvailable,
    realizedPriceEffectMyr:fifo.realizedPriceEffectMyr,realizedFxEffectMyr:fifo.realizedFxEffectMyr,
    realizedSellFeesMyr:fifo.realizedSellFeesMyr,unrealizedPriceEffectMyr:fifo.unrealizedPriceEffectMyr,
    unrealizedFxEffectMyr:fifo.unrealizedFxEffectMyr,totalPriceEffectMyr,totalFxEffectMyr,notes:fifo.notes,
   };
  });
  const performanceByCurrency=(["USD","MYR"] as const).map(currency=>{
   const snapshots=(historyRows.results??[]).filter(row=>row.currency===currency).map(row=>({
    snapshotDate:row.snapshot_date,recordedAt:row.recorded_at,totalValue:row.total_value,
    netExternalFlow:row.net_external_flow,completeness:row.completeness,
   }));
   const externalFlows=(externalFlowRows.results??[]).filter(row=>row.currency===currency).map(row=>({
    date:row.date,timestamp:row.timestamp,amount:row.amount,
   }));
   return {
    currency,twr:calculateTimeWeightedReturnV2(snapshots,accountingAsOfDate),
    xirr:calculateXirrFromSnapshotsV2(snapshots,externalFlows,accountingAsOfDate),
    dividendIncomeNative:dividendCashRows.results?.find(row=>row.currency===currency)?.amount??0,
   };
  });
  computedReport.accountingV2={
   positions:accountingPositions,performanceByCurrency,
   notes:[
    "FIFO is an alternative lot-accounting view; the existing average-cost fields remain primary and unchanged.",
    "FIFO quantity reconciliation is a consistency check, not proof that broker history contains every trade or transfer.",
    "XIRR and TWR are reported separately by native currency. No combined MYR return is inferred from today's FX rate.",
    "TWR chain-links complete snapshots using end-of-period external-flow timing; gaps over seven calendar days or incomplete snapshots withhold TWR.",
    "XIRR uses the exact external cash-flow ledger. Trades and dividends are internal portfolio movements, not external investor flows.",
    "USD price/FX decomposition is withheld when any required trade-date rate is missing. Older trades can be completed with /fxrate TRANSACTION_ID USD_MYR_RATE.",
    "Per-position dividend detail starts with the ticker-linked dividend ledger. Older untickered dividend entries remain included in currency-level portfolio returns only.",
    "Buy fees are capitalized into FIFO lot cost; realized sell fees are shown separately. Dividend-date FX effects are not decomposed.",
   ],
  };
 }catch{
  computedReport.accountingV2=null;
 }
 }
 const v2JournalPositions=computedReport.positions.filter(position=>position.decisionV2&&
  (position.source==="yahoo"||position.source==="cache")&&position.asOf!==null&&
  position.portfolio.marketPrice!==null&&Number.isFinite(position.portfolio.marketPrice)&&position.portfolio.marketPrice>0);
 if(v2JournalPositions.length)await db.batch(v2JournalPositions.map(position=>{
  const decision=position.decisionV2!;
  return db.prepare("INSERT INTO decision_journal (id,ticker,as_of_date,policy_version,action,legacy_action,news_decision,score,conviction,coverage,regime,close,stop,tp1,tp2,atr,features_json,gates_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ticker,as_of_date,policy_version) DO UPDATE SET action=excluded.action,legacy_action=excluded.legacy_action,news_decision=excluded.news_decision,score=excluded.score,conviction=excluded.conviction,coverage=excluded.coverage,regime=excluded.regime,close=excluded.close,stop=excluded.stop,tp1=excluded.tp1,tp2=excluded.tp2,atr=excluded.atr,features_json=excluded.features_json,gates_json=excluded.gates_json")
   .bind("decision_v2.0:"+position.portfolio.ticker+":"+position.asOf,position.portfolio.ticker,position.asOf,
    "decision_v2.0",decision.action,decision.legacyActionLabel,decision.legacyNewsDecision,decision.score,decision.conviction,decision.coverage,
    decision.regime,position.portfolio.marketPrice,position.bracketV2?.stopLoss??position.bracket.stopLoss,
    position.bracketV2?.takeProfit1??position.bracket.takeProfit1,position.bracketV2?.takeProfit2??position.bracket.takeProfit2,
    position.indicatorsV2?.atr14??null,
    JSON.stringify({features:decisionFeaturesByTicker.get(position.portfolio.ticker)?.values??null,families:decisionFeaturesByTicker.get(position.portfolio.ticker)?.families??null,researchComposite:decisionFeaturesByTicker.get(position.portfolio.ticker)?.researchComposite??null,
     entryQualityMet:decision.entryQualityMet,addBlockers:decision.addBlockers,advisories:decision.advisories,transition:decision.transition,dataQualityFlags:decision.dataQualityFlags,
     drivers:decision.drivers,counterEvidence:decision.counterEvidence}),
    JSON.stringify([...decision.gatesTriggered,...decision.addBlockers]),recordedAt);
 }));
 for(const position of computedReport.positions){
   if(!position.decisionV2)continue;
   const authoritative=applyDecisionAuthority(position.management,position.decisionV2,position.indicators?.adaptive.mode??position.bracket.analysisMode);
   position.management=authoritative;
   managementByTicker.set(position.portfolio.ticker,authoritative);
  }
 }
 // Record the existing v1 position decision once per dated candle. This is measurement only:
 // no score is inferred, and repeat /report or cron runs update the same unique row.
 const journalPositions=computedReport.positions.filter(position=>
  (position.source==="yahoo"||position.source==="cache")&&position.asOf!==null&&
  position.portfolio.marketPrice!==null&&Number.isFinite(position.portfolio.marketPrice)&&position.portfolio.marketPrice>0);
 if(journalPositions.length) await db.batch(journalPositions.map(position=>db.prepare(
  "INSERT INTO decision_journal (id,ticker,as_of_date,policy_version,action,legacy_action,news_decision,score,conviction,coverage,regime,close,stop,tp1,tp2,atr,features_json,gates_json,created_at) VALUES (?,?,?,?,?,?,?,NULL,NULL,NULL,NULL,?,?,?,?,?,?,?,?) ON CONFLICT(ticker,as_of_date,policy_version) DO UPDATE SET action=excluded.action,legacy_action=excluded.legacy_action,news_decision=COALESCE(excluded.news_decision,decision_journal.news_decision),close=excluded.close,stop=excluded.stop,tp1=excluded.tp1,tp2=excluded.tp2,atr=excluded.atr,features_json=excluded.features_json ,gates_json=excluded.gates_json"
 ).bind(
  "decision_v1:"+position.portfolio.ticker+":"+position.asOf,
  position.portfolio.ticker,position.asOf,"decision_v1",
  (v1ManagementByTicker.get(position.portfolio.ticker)??position.management).actionLabel,(v1ManagementByTicker.get(position.portfolio.ticker)??position.management).actionLabel,
  v1NewsDecisionByTicker.get(position.portfolio.ticker.toUpperCase())??null,
  position.portfolio.marketPrice,position.bracket.stopLoss,position.bracket.takeProfit1,position.bracket.takeProfit2,
  position.indicators?.adaptive.atr??position.indicators?.atr14??null,
  JSON.stringify({
   managementStatus:position.management.status,
   actionLabel:position.management.actionLabel,
   signal:position.indicators?.signal.label??null,
   rsi14:position.indicators?.adaptive.rsi??position.indicators?.rsi14??null,
   atr14:position.indicators?.adaptive.atr??position.indicators?.atr14??null,
   barsAvailable:position.indicators?.barsAvailable??null,
   analysisMode:position.indicators?.adaptive.mode??null,
   evidenceScore:position.evidence.score,
   evidenceConfidence:position.evidence.confidence,
  }),
  JSON.stringify({freshness:position.freshness.status,bracketStatus:position.bracket.status,sellable:position.sellable}),
  recordedAt
 )));
 // Persist the deterministic evidence assessment beside the dated monitoring snapshot.
 // The daily uniqueness key keeps repeated reviews of one candle idempotent.
 if(snapshotRows.length) await db.batch(computedReport.positions.filter(position=>marketData.has(position.portfolio.ticker)).map(position=>db.prepare("UPDATE position_monitoring_history SET evidence_score=?,evidence_confidence=?,evidence_json=? WHERE ticker=? AND as_of_date=?")
  .bind(position.evidence.score,position.evidence.confidence,JSON.stringify(position.evidence),position.portfolio.ticker,position.asOf)));
 const report={positions:computedReport.positions.map(position=>position.portfolio),currencies:computedReport.currencies};
 const risk={currencies:computedReport.risk};
 for(const position of computedReport.positions) managementByTicker.set(position.portfolio.ticker,position.management);
 const freshnessLabel=computedReport.freshness.status==="stale"?"STALE DATA":computedReport.freshness.status==="fresh"?"Fresh market data":"Freshness unknown";
 const freshnessDetails=computedReport.positions.filter(p=>p.assetType!=="mmf").map(p=>p.portfolio.ticker+": "+p.freshness.status+(p.asOf?" (as of "+p.asOf+", "+p.freshness.ageCalendarDays+" calendar days, "+p.freshness.missedTradingSessions+" completed weekday sessions missed)":" (no dated Yahoo candle)")).join("; ");
 const attentionSummary=formatDecisionV2AttentionSummary(computedReport),decisionPanel=formatDecisionV2Panel(computedReport);const lines:string[]=[];if(attentionSummary)lines.push(attentionSummary,"");if(decisionPanel)lines.push(decisionPanel,"");lines.push("## Portfolio calculation (combined MYR basis)","","**Market-data freshness: "+freshnessLabel+".** "+freshnessDetails,"","Prices use the latest available Yahoo Finance daily close, cached for 15 minutes. Manual prices are used when available if Yahoo data cannot be retrieved, but manual fallback values are undated and are not treated as dated market observations for history. Freshness is assessed in each exchange timezone; two or more completed weekday sessions without a newer candle trigger a stale flag. Weekends are excluded and the threshold tolerates one weekday holiday, but the feed does not include an authoritative exchange-holiday calendar. Portfolio-wide NAV, position weights, concentration, stop-risk and sizing use a combined MYR basis across USD and MYR holdings and cash. Individual prices, brackets, quantities, fees and wallet balances remain in their native trading currencies.","","### Market-data freshness","","Ticker | Source | As of | Exchange timezone | Age (calendar days) | Missed weekday sessions | Status","--- | --- | --- | --- | ---: | ---: | ---");
 for(const p of computedReport.positions){if(p.assetType==="mmf")continue;lines.push(p.portfolio.ticker+" | "+p.source+" | "+(p.asOf??"N/A")+" | "+(p.freshness.exchangeTimezone??"Unknown")+" | "+(p.freshness.ageCalendarDays??"N/A")+" | "+(p.freshness.missedTradingSessions??"N/A")+" | "+p.freshness.status);}
 if(computedReport.positions.some(p=>p.assetType!=="mmf"&&p.freshness.status==="unknown"))lines.push("- Undated or unavailable market observations cannot be confirmed fresh; manual fallback prices are shown as undated.");
 lines.push("","","### Positions","","Ticker | Sellability | CCY | Qty | Avg cost | Cost basis | Price | Market value | Unrealised P/L | Realised P/L | Weight of combined MYR portfolio","--- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---:");
 for(const p of computedReport.positions){const v=p.portfolio;const combinedWeight=computedReport.combinedPortfolio.positions.find(item=>item.ticker===v.ticker)?.weightPct??null;lines.push(v.ticker+" | "+(p.sellable?"Sellable":"NON-SELLABLE")+" | "+v.currency+" | "+v.quantity+" | "+v.averageCost.toFixed(4)+" | "+v.costBasis.toFixed(2)+" | "+(v.marketPrice===null?"N/A":v.marketPrice.toFixed(4))+" | "+(v.marketValue===null?"N/A":v.marketValue.toFixed(2))+" | "+(v.unrealizedPnl===null?"N/A":v.unrealizedPnl.toFixed(2))+" | "+(v.realizedHistoryComplete?(v.realizedPnl??0).toFixed(2):"History incomplete")+" | "+(combinedWeight===null?"N/A":combinedWeight.toFixed(2)+"%"));}
 for(const c of report.currencies){
   if(c.cash>0){const rate=computedReport.combinedPortfolio.usdMyrRate;const cashMyr=c.currency==="USD"?(rate===null?null:c.cash*rate):c.cash;const cashWeight=cashMyr===null||computedReport.combinedPortfolio.totalValueMyr===null?null:cashMyr/computedReport.combinedPortfolio.totalValueMyr*100;lines.push("Cash | "+c.currency+" | - | - | - | - | "+c.cash.toFixed(2)+" | - | - | "+(cashWeight===null?"N/A":cashWeight.toFixed(2)+"%"));}
 }
 lines.push("","","### Technical indicators","","Ticker | Source | As of | SMA20 | EMA20 | RSI14 | ATR14 | ATR % | Signal","--- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---");
 for(const [ticker,data] of marketData){
  const i=data.indicators;
  const n=(v:number|null)=>v===null?"N/A":v.toFixed(2);
  lines.push(ticker+" | "+data.source+" | "+data.date+" | "+n(i.sma[20])+" | "+n(i.ema[20])+" | "+n(i.rsi14)+" | "+n(i.atr14)+" | "+n(i.atrPct)+" | "+(i.signal.label??"Insufficient data"));
 }
 lines.push("","","### Indicators v2 and market regime","","These indicators feed Decision v2 as regime and feature inputs. On their own they do not change the v1 signal or bracket. Regime changes require two consecutive daily classifications; until then the previous confirmed regime is retained, or UNKNOWN is shown.","","Ticker | Benchmark | Benchmark as of | Candidate regime | Confirmed regime | 2-close confirmation | ADX14 | MACD histogram | SMA20 slope / ATR | Dist SMA20 / ATR | Dist SMA60 / ATR | High volatility","--- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---");
 for(const [ticker,data] of marketData){
  const v=data.indicatorsV2, r=data.regime;
  const n=(value:number|null)=>value===null?"N/A":value.toFixed(3);
  lines.push(ticker+" | "+(data.benchmarkSymbol??"N/A")+" | "+(data.benchmarkAsOf??"N/A")+" | "+r.candidate+" | "+r.regime+" | "+(r.confirmed?"Yes":"Pending")+" | "+n(v.adx14)+" | "+n(v.macd.histogram)+" | "+n(v.sma20SlopeAtr)+" | "+n(v.distanceSma20Atr)+" | "+n(v.distanceSma60Atr)+" | "+(r.highVol===null?"Unknown":r.highVol?"Yes":"No"));
 }
 lines.push("","","Ticker | ATR% percentile | BB width percentile | Donchian20 position | Donchian55 position | Volume ratio | Up/down volume ratio | Relative strength 60d | 52-week high | 52-week low | Median / P95 gap %","--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---");
 for(const [ticker,data] of marketData){
  const v=data.indicatorsV2;
  const n=(value:number|null)=>value===null?"N/A":value.toFixed(3);
  lines.push(ticker+" | "+n(v.atrPctPercentile)+" | "+n(v.bbWidthPercentile)+" | "+n(v.donchian20.position)+" | "+n(v.donchian55.position)+" | "+n(v.volumeRatio)+" | "+n(v.upDownVolumeRatio)+" | "+n(v.relativeStrength60)+" | "+n(v.high52Week)+" | "+n(v.low52Week)+" | "+n(v.medianAbsGapPct)+" / "+n(v.p95AbsGapPct));
 }
 lines.push("","","### V2 feature families","","Features are normalised to [-1, 1]. Correlated features are grouped into families; each family contribution is capped at the sum of its regime weights. The research composite and weight coverage are experimental diagnostics only, not a recommendation or trade signal. News remains unavailable unless a separate deterministic headline signal is supplied.","","Ticker | Regime | Trend contribution / weight | Momentum contribution / weight | Relative-strength contribution / weight | Volume contribution / weight | Risk contribution / weight | Research composite | Weight coverage | News feature","--- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---");
 for(const position of computedReport.positions){
  const f=position.featuresV2;if(!f)continue;
  const family=(name:"trend"|"momentum"|"relative_strength"|"volume"|"risk")=>{const item=f.families[name];return item.contribution===null?"N/A":item.contribution.toFixed(3)+" / "+item.weight.toFixed(2);};
  const n=(value:number|null)=>value===null?"N/A":value.toFixed(3);
  lines.push(position.portfolio.ticker+" | "+f.regime+" | "+family("trend")+" | "+family("momentum")+" | "+family("relative_strength")+" | "+family("volume")+" | "+family("risk")+" | "+n(f.researchComposite)+" | "+(f.weightCoverage*100).toFixed(1)+"% | "+n(f.news));
 }
 if(!marketData.size) lines.push("No Yahoo daily price history was available for the current holdings.");
 lines.push("","","### IPO / limited-history analysis","","The standard 20-bar technical model remains unchanged. For shorter histories, the system uses shorter, explicitly labelled lookbacks; these are provisional and lower-confidence, not equivalent to a mature chart.","","Ticker | Bars | Mode / maturity | Confidence | ATR used | Swing range | RSI used | Anchored VWAP | First-session low/high","--- | ---: | --- | --- | --- | --- | --- | ---: | ---:");
 for(const [ticker,data] of marketData){const a=data.indicators.adaptive;lines.push(ticker+" | "+data.indicators.barsAvailable+" | "+a.mode+" / "+a.maturityStage+" | "+a.confidence+" | "+(a.atr===null?"N/A":"ATR("+a.atrPeriod+") "+a.atr.toFixed(4))+" | "+(a.swingLow===null?"N/A":"Low "+a.swingLow.toFixed(4)+" / High "+(a.swingHigh??0).toFixed(4)+" ("+a.swingPeriod+" bars)")+" | "+(a.rsi===null?"N/A":"RSI("+a.rsiPeriod+") "+a.rsi.toFixed(1))+" | "+(a.anchoredVwap===null?"N/A":a.anchoredVwap.toFixed(4))+" | "+(a.listingDayLow===null?"N/A":a.listingDayLow.toFixed(4)+" / "+(a.listingDayHigh??0).toFixed(4)));}
 lines.push("","","### Suggested brackets (native currency)","","Ticker | Status | Stop loss | TP1 | TP2 | R/R TP1 | R/R TP2 | Support | Resistance | Indicative gain-lock reference (50%) | Indicative gain above cost/share | Stop vs avg cost","--- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---:");
 for(const h of rows){
  const b=bracketByTicker.get(h.ticker)!;
  const decimals=h.currency==="MYR"&&(priceByTicker.get(h.ticker)??1)<1?3:2;
  const n=(v:number|null)=>v===null?"N/A":v.toFixed(decimals);
  const signedPct=(v:number|null)=>v===null?"N/A":(v>0?"+":"")+v.toFixed(2)+"%";
  lines.push(h.ticker+" | "+b.status+" | "+n(b.stopLoss)+" | "+n(b.takeProfit1)+" | "+n(b.takeProfit2)+" | "+(b.riskReward1===null?"N/A":b.riskReward1.toFixed(2))+" | "+(b.riskReward2===null?"N/A":b.riskReward2.toFixed(2))+" | "+n(b.support)+" | "+n(b.resistance)+" | "+n(b.profitLockLevel)+" | "+n(b.profitLockGainPerShare)+" | "+signedPct(b.stopPctFromAverageCost));
  if(b.profitLockLevel!==null&&b.profitLockGainPerShare!==null){
   const lockedTotal=b.profitLockGainPerShare*h.qty;
   const stopGainPerShare=b.stopLoss===null?null:b.stopLoss-h.avg_cost;
   const stopGainTotal=stopGainPerShare===null?null:stopGainPerShare*h.qty;
   const signedMoney=(v:number|null)=>v===null?"N/A":(v>0?"+":"")+v.toFixed(2);
   lines.push("  - "+h.ticker+" indicative gain-lock reference is "+n(b.profitLockGainPerShare)+" per share ("+n(lockedTotal)+" total) at the current calculation. This is an indicative amount above average cost, not a realised or protected gain. The effective stop currently implies "+signedMoney(stopGainPerShare)+" per share ("+signedMoney(stopGainTotal)+" total) versus average cost, before exit fees and slippage. This gain-lock reference recalculates from the latest close and is advisory only; it does not automatically move or enforce the effective stop.");
  }
  if(b.status!=="ready") lines.push("  - "+h.ticker+": "+b.note);
  else if(b.note.includes("Target ladder anchored")) lines.push("  - "+h.ticker+": "+b.note);
  if(b.analysisMode!=="standard") lines.push("  - Analysis mode: "+b.analysisMode+" ("+b.confidence+" confidence; "+b.barsAvailable+" bars). ATR("+b.atrPeriod+") and "+b.swingPeriod+"-bar swing levels are provisional.");
  const describeTarget=(method:string,reference:number|null,label:string)=>{
   if(method==="structure")return label+" uses confirmed chart structure near "+n(reference)+" with an ATR cushion";
   if(method==="measured_move")return label+" uses a measured-move projection from a confirmed breakout";
   if(method==="volatility_projection")return label+" uses a lower-confidence ATR projection because no clean structural target was available";
   if(method==="no_clean_target")return "no clean structural "+label+" cleared the minimum reward/risk distance; the target is withheld";
   if(method==="technical_resistance")return label+" is capped by observed technical resistance at "+n(reference);
   if(method==="risk_multiple_capped_by_52_week_high")return label+" uses the risk-multiple objective capped by the 52-week high at "+n(reference);
   return label+" uses the legacy risk-multiple fallback";
  };
  lines.push("  - TP1 method: "+describeTarget(b.takeProfit1Method,b.takeProfit1Reference,"TP1")+".");
  lines.push("  - TP2 method: "+describeTarget(b.takeProfit2Method,b.takeProfit2Reference,"TP2")+".");
 }
 lines.push("","","### Brackets v2 (structural levels)","","For mature positions with standard history and valid exchange metadata, V2 structural stops, targets and the ratcheted high-watermark stop are authoritative for management, exit planning, portfolio risk and sizing. Short-history or incomplete-market cases retain the explicitly labelled provisional V1 levels. Gross breakeven win rate is before costs; the fee-adjusted figure is withheld when the configured Moomoo fee estimate is incomplete. No level is an order instruction.","","Ticker | Status | Stop | Stop basis | Higher low | TP1 | TP2 | R/R TP1 | Gross breakeven | Net breakeven | Volatility | Target method | Tick source","--- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---");
 for(const h of rows){const b=bracketV2ByTicker.get(h.ticker)!;const decimals=b.tickSize===null?(h.currency==="MYR"?3:4):b.tickSize<0.001?4:b.tickSize<0.01?3:2;const n=(v:number|null)=>v===null?"N/A":v.toFixed(decimals);lines.push(h.ticker+" | "+b.status+" | "+n(b.stopLoss)+" | "+(b.stopBasis??"N/A")+(b.lossCapBinding?" (cap binding)":"")+" | "+n(b.recentHigherLow)+" | "+n(b.takeProfit1)+" | "+n(b.takeProfit2)+" | "+(b.riskReward1===null?"N/A":b.riskReward1.toFixed(2))+" | "+(b.breakevenWinRateGross===null?"N/A":(b.breakevenWinRateGross*100).toFixed(1)+"%")+" | "+(b.breakevenWinRateNet===null?"N/A":(b.breakevenWinRateNet*100).toFixed(1)+"%")+" | "+(b.volatilityClass??"N/A")+" | "+(b.targetMethod??"N/A")+" | "+(b.tickSource??"N/A"));if(b.note)lines.push("  - "+h.ticker+": "+b.note);if(b.feeNote)lines.push("  - Fee estimate: "+b.feeNote);}
 lines.push("","","### Trailing stop v2","","V2 uses the highest daily high as its Chandelier watermark and never resets that global watermark when shares are added. A new lot's protective stop is shown separately when its entry price is known. The 3.0× / 2.5× / 2.0× ATR stages use the persisted first-available risk-per-share anchor; imported holdings are seeded from the first v2 bracket available after rollout. For mature V2-authoritative positions, the V2 effective stop governs daily-close management and the read-only exit plan. V1 trailing state is retained for comparison and rollback only. Time-stop scoring is withheld until a deterministic decision score exists. Intraday breach flags are informational only and never override daily-close logic.","","Ticker | Highest high | High date | Mode | Watermark value | ATR multiplier | V2 chandelier | Lot protective stop | V2 effective stop | Time stop | Intraday breach possible","--- | ---: | --- | ---: | ---: | ---: | ---: | --- | ---");
 for(const h of rows){const t=trailingV2ByTicker.get(h.ticker);const lastPrice=priceByTicker.get(h.ticker)??1;const decimals=h.currency==="USD"&&lastPrice<1?4:h.currency==="MYR"&&lastPrice<3?3:2;const n=(v:number|null|undefined)=>v===null||v===undefined?"N/A":v.toFixed(decimals);lines.push(h.ticker+" | "+n(t?.highestHigh??null)+" | "+(t?.state?.highWatermarkHighDate??"N/A")+" | "+(t?.watermarkMode??"high")+" | "+n(t?.watermarkValue??null)+" | "+n(t?.atrMultiplier??null)+" | "+n(t?.candidateChandelier??null)+" | "+n(t?.lotProtectiveStop??null)+" | "+n(t?.effectiveStop??null)+" | "+(t?.timeStopAdvisory?"Yes":"No / not assessed")+" | "+(t?.intradayStopBreachPossible?"Yes":"No"));}

 lines.push("","","### Stop protection review","","The indicative gain-lock reference is recalculated from the current close and average cost. It is not persisted as a stop, is not enforced by the trailing-stop ratchet, and does not place or modify broker orders. The effective stop remains the highest applicable technical bracket, chandelier candidate or previously ratcheted stop. A positive reference-to-stop gap means the effective stop is below the indicative gain-lock reference; it is a level difference, not a guaranteed loss or recoverable amount.","","Ticker | Current price | Indicative gain-lock reference | Price to reference | Effective stop | Price to stop | Reference-to-stop gap/share | Gap total | Review","--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---");
 for(const position of computedReport.positions){
  if(position.assetType==="mmf"||!position.sellable)continue;
  const review=position.stopProtection;
  const currency=position.portfolio.currency;
  const price=position.portfolio.marketPrice;
  const decimals=currency==="MYR"&&(price??1)<1?3:2;
  const n=(value:number|null)=>value===null?"N/A":value.toFixed(decimals);
  const signed=(value:number|null)=>value===null?"N/A":(value>0?"+":"")+value.toFixed(decimals);
  const pct=(value:number|null)=>value===null?"":" ("+(value>0?"+":"")+value.toFixed(2)+"%)";
  const distance=(value:number|null,percentage:number|null)=>value===null?"N/A":signed(value)+pct(percentage);
  const total=(value:number|null)=>value===null?"N/A":value.toFixed(2);
  const reviewLabel=review.status==="no_gain_lock"?"No gain-lock reference available"
   :review.status==="stop_unavailable"?"Effective stop unavailable"
   :review.status==="effective_stop_below_floor"?"Reference above effective stop"
   :"Effective stop at/above reference";
  lines.push(position.portfolio.ticker+" | "+n(price)+" | "+n(review.gainLockFloor)+" | "+distance(review.distanceToGainLockPerShare,review.distanceToGainLockPct)+" | "+n(review.effectiveStop)+" | "+distance(review.distanceToStopPerShare,review.distanceToStopPct)+" | "+n(review.floorToStopGapPerShare)+" | "+total(review.floorToStopGapTotal)+" | "+reviewLabel);
 }
 lines.push("All indicative gain-lock references are advisory only. 'Price to reference/stop' is current price minus that level; percentages use current price as the denominator. 'Gap total' multiplies the positive reference-to-stop gap per share by the currently recorded quantity. It does not estimate execution proceeds, fees, slippage or guaranteed loss.");
 lines.push("","","### High-watermark trailing stop","","Daily-close chandelier stop = highest valid close since position tracking began minus 2.5 × ATR(14). The effective stop is the highest of the current technical stop, chandelier candidate and previously stored stop. Each row identifies which component set the stop, and provisional labels include history length and confidence. The stop only ratchets upward within the position lifecycle; it does not automatically loosen. A new position/additional purchase or changed average cost resets the watermark reference to the current close, while retaining the already established stop. A full exit clears the stored state. Yahoo split events adjust the prior watermark and stop into the post-split price scale.","","Ticker | Bars / confidence | Highest close | Watermark date | ATR multiplier | Technical stop | Chandelier candidate | Previous stop | Effective stop | Stop source","--- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---");
  for(const h of rows){if(h.asset_type==="mmf")continue;const t=trailingByTicker.get(h.ticker);const state=t?.state;const md=marketData.get(h.ticker);const indicators=md?.indicators;const bars=indicators?.barsAvailable??null;const mode=indicators?.adaptive.mode??bracketByTicker.get(h.ticker)?.analysisMode??null;const confidence=indicators?.adaptive.confidence??bracketByTicker.get(h.ticker)?.confidence??null;const ipoDiscoveryWithoutBracket=mode==="ipo_early_stage"&&(bars??0)<5;const decimals=h.currency==="MYR"&&(priceByTicker.get(h.ticker)??1)<1?3:2;const n=(v:number|null|undefined)=>v==null?"N/A":v.toFixed(decimals);const effective=ipoDiscoveryWithoutBracket?null:t?.effectiveStop??null;const source=ipoDiscoveryWithoutBracket?"Withheld: IPO discovery (<5 bars)":computedReport.positions.find(position=>position.portfolio.ticker===h.ticker)?.trailing?.stopSource??(effective===null?"Unavailable":"Source not identified");lines.push(h.ticker+" | "+(bars===null?"N/A":bars+" bars / "+(confidence??"unknown"))+" | "+n(state?.highestClose)+" | "+(state?.highWatermarkDate??"N/A")+" | "+(state?.atrMultiplier.toFixed(2)??"N/A")+" | "+n(t?.technicalStop)+" | "+n(ipoDiscoveryWithoutBracket?null:t?.candidateChandelier)+" | "+n(t?.previousStop)+" | "+n(effective)+" | "+source);}
  lines.push("","","### Concentration review","","Position weights use combined MYR NAV, including both USD and MYR cash and all valued holdings.");
 const concentrated=computedReport.combinedConcentration;
 if(concentrated.length) for(const p of concentrated) lines.push("- **"+p.ticker+" ("+p.currency+"):** "+p.weightPct.toFixed(2)+"%, above the 25% combined-portfolio review threshold.");
 else if(computedReport.combinedPortfolio.valuationComplete) lines.push("- No priced position exceeds 25% of combined MYR NAV.");
 else lines.push("- Combined concentration is withheld because a holding valuation or validated USD/MYR rate is missing.");
 lines.push("- Beta-based exposure screening is unavailable because beta data is not currently supplied.");
 lines.push("","","### Automatic position-risk sizing","","Read-only sizing uses combined MYR NAV: 1% risk budget per position, 5% aggregate current-price-to-stop exposure cap, and 25% maximum position weight across both markets. Limited-history confidence reduces the per-position budget (moderate 75%, low 50%, very low 25%). Fresh prices, valid stops, complete combined valuation and required FX are required for every holding; otherwise sizing is withheld. Risk budget and stop exposure are shown in MYR; order quantities and cash affordability remain in native currency. Quantities are rounded down to 100 shares for MYR and 1 share for USD. These are model assumptions for review, not user-configured settings, guaranteed losses or orders.","","Ticker | Status | Risk budget (MYR) | Current stop exposure (MYR) | Max allowed qty | Additional qty | Excess qty","--- | --- | ---: | ---: | ---: | ---: | ---");
 for(const p of computedReport.positions){
  if(p.assetType==="mmf"||p.portfolio.quantity<=0)continue;
  const s=p.sizing;
  if(!s){lines.push(p.portfolio.ticker+" | unavailable | N/A | N/A | N/A | N/A | N/A");continue;}
  const fmt=(v:number|null)=>v===null?"N/A":v.toLocaleString("en-US",{maximumFractionDigits:4});
  const myr=(v:number|null|undefined)=>v===null||v===undefined?"N/A":"MYR "+v.toFixed(2);
  lines.push(p.portfolio.ticker+" | "+s.status.replace(/_/g," ").toUpperCase()+" | "+myr(s.riskBudget)+" | "+myr(s.currentStopExposureMyr)+" | "+fmt(s.maximumAllowedQuantity)+" | "+fmt(s.recommendedAdditionalQuantity)+" | "+fmt(s.excessQuantity));
  lines.push("  - "+s.reason+(s.provisional?" Confidence haircut applied: "+(s.confidenceFactor*100).toFixed(0)+"%.":""));
 }
 lines.push("A zero additional quantity means the risk, concentration or cash limit leaves no room to add. An excess quantity means the current holding exceeds the model's reference size; it is a review flag, not an automatic sell instruction. This calculation uses current-price-to-stop distance, not cost-basis P/L at stop.");
 lines.push("","","### Combined portfolio risk at current stop levels","","MYR-converted portfolio-wide cost-basis stop scenario, not a forecast. It assumes each non-MMF position exits at its calculated stop; fees, slippage, gaps and liquidity are excluded.");
  if(computedReport.combinedRisk){const r=computedReport.combinedRisk;lines.push("- Combined gross loss: MYR "+(r.grossLoss??0).toFixed(2)+"; gain offset: MYR "+(r.gainOffset??0).toFixed(2)+"; net P/L at stops: MYR "+(r.netPnlAtStops??0).toFixed(2)+"; worst-case loss after gain offsets: MYR "+(r.worstCaseLoss??0).toFixed(2)+"; "+(r.worstCaseLossPct===null?"N/A":r.worstCaseLossPct.toFixed(2)+"% of combined NAV")+". Coverage "+r.coveredPositions+"/"+r.eligiblePositions+".");for(const p of r.positions){lines.push("- "+p.ticker+(p.provisional?" (provisional)":"")+": cost-basis loss at stop MYR "+(p.grossLoss===null?"N/A":p.grossLoss.toFixed(2))+"; gain MYR "+(p.gainAtStop===null?"N/A":p.gainAtStop.toFixed(2))+"; net P/L MYR "+(p.pnlAtStop===null?"N/A":p.pnlAtStop.toFixed(2))+"; current-price-to-stop exposure MYR "+(p.priceToStopExposure===null?"N/A":p.priceToStopExposure.toFixed(2))+".");}}else lines.push("- Combined stop risk withheld because combined valuation, FX or a holding stop is incomplete.");
  lines.push("","","### Portfolio risk V2","","Historical MYR-denominated return-risk analytics for quoted non-MMF positions. Cash and money-market funds are treated as zero-return NAV weight in the return matrix; USD exposure stress includes USD holdings, MMFs and cash. These are descriptive historical measures, not forecasts, guaranteed losses or trade instructions. V2 sizing flags are informational only and do not change the existing position-sizing output.");
  const riskV2=computedReport.portfolioRiskV2;
  if(!riskV2)lines.push("- Portfolio risk V2 is unavailable.");
  else if(riskV2.status!=="ready"){
   lines.push("- Status: "+riskV2.status.replace(/_/g," ")+". Portfolio-wide volatility, VaR/ES, drawdown and risk contributions are withheld.");
   if(riskV2.incompleteTickers.length)lines.push("- Incomplete positions: "+riskV2.incompleteTickers.join(", ")+".");
   for(const note of riskV2.notes)lines.push("- "+note);
  }else{
   const n=(value:number|null)=>value===null?"N/A":value.toFixed(2)+"%";
   const count=(value:number|null)=>value===null?"N/A":value.toFixed(2);
   lines.push("- Observations: "+riskV2.observations+" aligned daily returns through "+riskV2.asOfDate+".");
   lines.push("- Historical volatility: "+n(riskV2.portfolioVolatilityDailyPct)+" daily; "+n(riskV2.portfolioVolatilityAnnualizedPct)+" annualized.");
   lines.push("- Historical 95% VaR / ES: 1-day "+n(riskV2.historicalVaR95OneDayPct)+" / "+n(riskV2.historicalES95OneDayPct)+"; 10-day approximation "+n(riskV2.historicalVaR95TenDayPct)+" / "+n(riskV2.historicalES95TenDayPct)+".");
   lines.push("- Drawdown: maximum "+n(riskV2.maxDrawdownPct)+"; current "+n(riskV2.currentDrawdownPct)+".");
   lines.push("- Effective number of bets: value-weighted "+count(riskV2.effectiveBetsValueWeighted)+"; risk-weighted "+count(riskV2.effectiveBetsRiskWeighted)+".");
   lines.push("- USD exposure: "+n(riskV2.usdExposurePctNav)+" of combined NAV; static USD/MYR +5% / -5% stress impact: "+n(riskV2.usdFxUp5PctNavImpact)+" / "+n(riskV2.usdFxDown5PctNavImpact)+".");
   lines.push("- Simultaneous USD and MYR benchmark -10% stress impact: "+n(riskV2.marketDown10PctStressNavImpact)+" of NAV (beta-based scenario, not a forecast).");
   lines.push("","**Correlation clusters**","Cluster | Holdings | Combined NAV exposure | Stop exposure | 2.5% stop-risk cap");
   lines.push("--- | --- | ---: | ---: | ---");
   for(const cluster of riskV2.clusters)lines.push(cluster.id+" | "+cluster.tickers.join(", ")+" | "+n(cluster.exposurePctNav)+" | "+n(cluster.stopExposurePctNav)+" | "+(cluster.stopExposurePctNav===null?"Not assessed":cluster.overStopExposureCap?"Exceeded":"Within cap"));
   lines.push("","**Position risk and sizing diagnostics**","Ticker | Annualized volatility | Beta | Risk contribution | Share of portfolio risk | >35% contributor | Cluster cap | Volatility scale");
   lines.push("--- | ---: | ---: | ---: | ---: | --- | ---:");
   for(const position of [...riskV2.positions].sort((a,b)=>(b.shareOfPortfolioRiskPct??-Infinity)-(a.shareOfPortfolioRiskPct??-Infinity))){
    lines.push(position.ticker+" | "+n(position.annualizedVolatilityPct)+" | "+count(position.beta)+" | "+n(position.riskContributionPct)+" | "+n(position.shareOfPortfolioRiskPct)+" | "+(position.highRiskContribution?"Yes":"No")+" | "+(position.clusterStopExposurePctNav===null?"Not assessed":position.clusterCapExceeded?"Exceeded":"Within cap")+" | "+count(position.volatilityScale));
   }
   for(const beta of riskV2.portfolioBetaByCurrency)lines.push("- "+beta.currency+" sleeve beta: "+count(beta.beta)+" ("+beta.observations+" aligned observations).");
   for(const note of riskV2.notes)lines.push("- "+note);
  }
  const riskQueue=computedReport.portfolioRiskV2ActionQueue??[];
  lines.push("","**Risk-contribution attention queue**");
  if(!riskQueue.length)lines.push("- No eligible V2 risk-contribution queue is available.");
  else for(const item of riskQueue)lines.push("- "+item.ticker+" | "+item.action+" | priority "+item.priority+" | "+item.reasons.join("; "));
  lines.push("","","### Accounting V2","","FIFO, dividend and per-currency performance diagnostics are an alternative view. Existing average-cost P/L, holdings, sizing, stops and action labels are unchanged.");
  const accounting=computedReport.accountingV2;
  if(!accounting)lines.push("- Accounting V2 is unavailable; the existing portfolio report remains authoritative.");
  else{
   for(const performance of accounting.performanceByCurrency){
    const twr=performance.twr,xirr=performance.xirr;
    lines.push("- "+performance.currency+" performance ("+(twr.startDate??"N/A")+" to "+(twr.endDate??"N/A")+"): TWR "+(twr.status==="ready"?twr.totalReturnPct!.toFixed(2)+"% total / "+(twr.annualizedReturnPct===null?"annualization withheld (<30 days)":twr.annualizedReturnPct.toFixed(2)+"% annualized"):"unavailable ("+twr.status+")")+
     "; XIRR "+(xirr.status==="ready"?xirr.annualizedReturnPct!.toFixed(2)+"% annualized":"unavailable ("+xirr.status+")")+
     "; dividend income "+performance.dividendIncomeNative.toFixed(2)+" "+performance.currency+".");
   }
   lines.push("","Ticker | FIFO realized P/L | FIFO unrealized P/L | Net dividends | FIFO total return | Price effect MYR | FX effect MYR | Realized sell fees MYR | FX decomposition");
   lines.push("--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---");
   for(const position of accounting.positions){
    const fmt=(value:number|null)=>value===null?"N/A":value.toFixed(2);
    lines.push(position.ticker+" | "+fmt(position.fifoRealizedPnlNative)+" | "+fmt(position.fifoUnrealizedPnlNative)+" | "+
     position.dividendIncomeNative.toFixed(2)+" | "+fmt(position.fifoTotalReturnPnlNative)+" | "+fmt(position.totalPriceEffectMyr)+" | "+
     fmt(position.totalFxEffectMyr)+" | "+fmt(position.realizedSellFeesMyr)+" | "+(position.currency==="MYR"?"Not applicable":position.fxEffectAvailable?"Available":"Unavailable"));
    if(!position.fifoQuantityReconciled&&position.notes.length)lines.push("  - "+position.notes.join(" "));
   }
   for(const note of accounting.notes)lines.push("- "+note);
  }
  lines.push("","","### Native-currency stop-risk detail (supplemental)","","The following USD and MYR rows are diagnostic breakdowns only; combined MYR risk above is the portfolio-wide basis.");
 for(const c of risk.currencies){
  const total=c.totalValue===null?"N/A":c.totalValue.toFixed(2);
  const loss=c.worstCaseLoss===null?"INCOMPLETE":c.worstCaseLoss.toFixed(2);
  const pct=c.worstCaseLossPct===null?"N/A":c.worstCaseLossPct.toFixed(2)+"%";
  lines.push("- **"+c.currency+":** Portfolio value "+total+"; estimated loss at stops "+loss+"; "+pct+" of portfolio value; "+c.coveredPositions+"/"+c.eligiblePositions+" positions covered"+(c.incompleteTickers.length?"; missing brackets: "+c.incompleteTickers.join(", "):"")+".");
 }
 for(const c of risk.currencies){
  lines.push("  - "+c.currency+" per-position stop exposure:");
  for(const p of c.positions){
   if(p.pnlAtStop===null){lines.push("    - "+p.ticker+": incomplete stop data.");continue;}
   const gain=p.gainAtStop===null?"N/A":c.currency+" "+p.gainAtStop.toFixed(2);
   const share=p.grossLossContributionPct===null?"N/A":p.grossLossContributionPct.toFixed(1)+"% of gross stop losses";
   lines.push("    - "+p.ticker+(p.provisional?" (provisional)":"")+": cost-basis loss at stop "+c.currency+" "+(p.grossLoss??0).toFixed(2)+"; gain at stop "+gain+"; net P/L at stop "+(p.pnlAtStop===null?"N/A":c.currency+" "+p.pnlAtStop.toFixed(2))+"; current-price-to-stop exposure "+(p.priceToStopExposure===null?"N/A":c.currency+" "+p.priceToStopExposure.toFixed(2))+"; "+share+".");
  }
  lines.push("  - Gross downside before gain offsets: "+(c.grossLoss===null?"INCOMPLETE":c.currency+" "+c.grossLoss.toFixed(2))+"; gains at stops offset "+(c.gainOffset===null?"N/A":c.currency+" "+c.gainOffset.toFixed(2))+".");
 }
 lines.push("","A stop above average cost contributes a gain at that stop, not a loss. Cost-basis P/L at stop is distinct from current-price-to-stop exposure. MMFs are excluded as cash-equivalents. The headline portfolio P/L nets gains at stops against cost-basis losses. No fee or slippage assumption is configured, so both remain excluded. A currency result is withheld if any equity/ETF position lacks a valid stop or the currency portfolio value is incomplete.","","Educational reference only, not licensed investment advice. Market data may be delayed, incomplete or stale; verify current prices and exchange sessions before acting.");
 lines.push("","","### Evidence confidence (not a probability)","","The score measures evidence completeness and quality, not the probability of profit or a forecast of returns. High confidence requires at least 60 valid daily bars, fresh dated market data, complete volatility/trend/exit evidence and valid risk/reward. Adverse signals and high volatility reduce confidence because they are real risks, not missing data. No confidence label changes a stop, target, holding or order.","","Ticker | Score | Confidence | History | Volatility | Trend | Exit | R/R | Freshness","--- | ---: | --- | --- | --- | --- | --- | --- | ---");
 for(const p of computedReport.positions){if(p.assetType==="mmf")continue;const e=p.evidence;const levels=new Map(e.dimensions.map(d=>[d.key,d.level]));lines.push(p.portfolio.ticker+" | "+e.score+"/100 | "+e.confidence.toUpperCase()+" | "+levels.get("price_history")+" | "+levels.get("volatility")+" | "+levels.get("trend")+" | "+levels.get("exit_structure")+" | "+levels.get("risk_reward")+" | "+levels.get("data_freshness"));for(const limitation of e.limitations)lines.push("  - Evidence limitation: "+limitation);for(const next of e.nextEvidence)lines.push("  - What improves the assessment: "+next);}
 lines.push("","","### Position management advisor (read-only)","","Based on the latest available daily close and the current bracket. Limited-history positions use adaptive lookbacks and lower confidence; no orders or holdings are changed.","","Ticker | Status | ATR distance to stop | Advisor view","--- | --- | ---: | ---");
 for(const h of rows){
  const a=managementByTicker.get(h.ticker)!;
  lines.push(h.ticker+" | "+a.status+" | "+(a.stopDistanceAtr===null?"N/A":a.stopDistanceAtr.toFixed(2)+" ATR")+" | "+a.title);
  lines.push("  - "+a.action);
  for(const reason of a.reasons) lines.push("  - Note: "+reason);
  for(const flag of a.flags) lines.push("  - Caution: "+flag);
 }
 lines.push("","","### TP1 / TP2 / stop exit quantities","","These are read-only quantity policies, not orders or guaranteed fills. TP1 target percentage is rounded down to the known lot increment; the actual sell percentage can therefore be lower. TP2 is the full then-remaining quantity only after TP1 has actually filled. If TP2 is reached first, it applies to the full current recorded holding. SL always covers the full current recorded holding; after a real partial sale is recorded, the next report recalculates SL quantity from the updated holding. TP1 completion is inferred from the latest recorded transaction: a sell after the most recent buy marks the partial exit as completed. This never changes holdings by itself.");
 for(const p of computedReport.positions){if(p.assetType==="mmf"||p.portfolio.quantity<=0)continue;const x=p.exitPlan;if(!x?.configured){lines.push("- "+p.portfolio.ticker+": automatic exit sizing unavailable because its lot/fractional increment is not safely known. No TP/SL quantity is proposed. No manual override is available.");continue;}const fmt=(v:number|null)=>v===null?"N/A":v.toLocaleString("en-US",{maximumFractionDigits:8});const actual=x.tp1ActualFraction===null?"N/A":(x.tp1ActualFraction*100).toFixed(2)+"%";lines.push("- **"+p.portfolio.ticker+" ("+p.portfolio.currency+"):** "+("automatic allocation")+"; current recorded quantity "+fmt(x.quantity)+"; TP1 "+(x.tp1AlreadyFilled?"already marked filled; no new TP1 quantity": "target "+((x.tp1Fraction??0)*100).toFixed(1)+"%; sell "+fmt(x.tp1Quantity)+" ("+actual+" actual after lot rounding)")+", keep "+fmt(x.tp1Remaining)+"; TP2 sell "+fmt(x.tp2QuantityAfterTp1)+(x.tp1Quantity===0&&!x.tp1AlreadyFilled?" if TP1 partial is skipped":" only after TP1 fills")+". SL covers "+fmt(x.slQuantity)+" of the current recorded holding. Lot size "+fmt(x.lotSize)+".");lines.push("  - TP2 before TP1: sell the full then-current holding ("+fmt(x.quantity)+"), not the post-TP1 remainder.");lines.push("  - Automatic trigger assessment: "+x.decision.status.replace(/_/g," ").toUpperCase()+"; quantity "+(x.decision.quantity===null?"N/A":fmt(x.decision.quantity))+"; "+x.decision.reason+(x.decision.triggerPrice===null?"":" Trigger level: "+x.decision.triggerPrice.toFixed(p.portfolio.currency==="MYR"&&(p.portfolio.marketPrice??1)<1?3:2))+". This is a review signal, not an order.");lines.push("  - Estimated TP1 proceeds: "+(x.tp1AlreadyFilled?"already marked filled":x.tp1EstimatedProceeds===null?"N/A":p.portfolio.currency+" "+x.tp1EstimatedProceeds.toFixed(2))+"; TP2 after TP1: "+(x.tp2EstimatedProceedsAfterTp1===null?"N/A":p.portfolio.currency+" "+x.tp2EstimatedProceedsAfterTp1.toFixed(2))+"; SL proceeds: "+(x.slEstimatedProceeds===null?"N/A":p.portfolio.currency+" "+x.slEstimatedProceeds.toFixed(2))+".");if(x.slEstimatedProceeds===null)lines.push("  - SL quantity is a sizing rule only; no validated stop price is available, so there is no actionable SL trigger level.");for(const note of x.notes)lines.push("  - "+note);}
 lines.push("","","### Position monitoring history","","Snapshots are recorded only from valid, dated Yahoo daily candles. Re-running /report for the same candle updates that candle's observation rather than creating duplicates. Manual fallback prices are not assigned a fabricated market date. Changes compare the latest two recorded candles; stop tightening/loosening is measured for long positions in native currency.");
 for(const h of rows){
  const historyRows=await db.prepare("SELECT as_of_date,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,atr14,rsi14,signal FROM position_monitoring_history WHERE ticker=? ORDER BY as_of_date DESC LIMIT 5").bind(h.ticker).all<{as_of_date:string;close_price:number|null;status:string;stop_loss:number|null;take_profit1:number|null;take_profit2:number|null;gain_lock_floor:number|null;atr14:number|null;rsi14:number|null;signal:string|null}>();
  const snapshots=(historyRows.results??[]).reverse();
  lines.push("","**"+h.ticker+"**");
  if(!snapshots.length){lines.push("- No daily monitoring snapshots recorded yet.");continue;}
  lines.push("Date | Close | Status | Stop | TP1 | TP2 | Change vs previous","--- | ---: | --- | ---: | ---: | ---: | ---");
  let previous:MonitoringSnapshot|null=null;
  for(const row of snapshots){
   const current:MonitoringSnapshot={asOfDate:row.as_of_date,closePrice:row.close_price,status:row.status,stopLoss:row.stop_loss,takeProfit1:row.take_profit1,takeProfit2:row.take_profit2,gainLockFloor:row.gain_lock_floor,atr14:row.atr14,rsi14:row.rsi14,signal:row.signal};
   const change=compareMonitoringSnapshots(previous,current);
   const money=(v:number|null)=>v===null?"N/A":v.toFixed(2);
   const changes:string[]=[];
   if(change.statusChange) changes.push("status "+change.statusChange);
   if(change.closeChangePct!==null) changes.push("close "+(change.closeChangePct>0?"+":"")+change.closeChangePct.toFixed(2)+"%");
   if(change.stopChange&&change.stopChange!=="unchanged") changes.push("stop "+change.stopChange);
   if(change.tp1Change&&change.tp1Change!=="unchanged") changes.push("TP1 "+change.tp1Change);
   if(change.tp2Change&&change.tp2Change!=="unchanged") changes.push("TP2 "+change.tp2Change);
   lines.push(row.as_of_date+" | "+money(row.close_price)+" | "+row.status+" | "+money(row.stop_loss)+" | "+money(row.take_profit1)+" | "+money(row.take_profit2)+" | "+(changes.join("; ")|| (previous?"No material level/status change":"Initial snapshot")));
   previous=current;
  }
   const latest=snapshots[snapshots.length-1];
   lines.push("- Latest indicative gain-lock reference: "+(latest.gain_lock_floor===null?"N/A":latest.gain_lock_floor.toFixed(2))+"; ATR14: "+(latest.atr14===null?"N/A":latest.atr14.toFixed(2))+"; RSI14: "+(latest.rsi14===null?"N/A":latest.rsi14.toFixed(2))+"; signal: "+(latest.signal??"N/A")+".");
  }
  lines.push("","","### Native currency detail");
  for(const cur of report.currencies) lines.push("- **"+cur.currency+":** Cash "+cur.cash.toFixed(2)+"; cost basis "+cur.costBasis.toFixed(2)+"; market value "+(cur.totalValue===null?"incomplete (missing price)":cur.totalValue.toFixed(2))+"; unrealised P/L "+(cur.unrealizedPnl===null?"N/A":cur.unrealizedPnl.toFixed(2))+"; realised P/L with verified history "+cur.realizedPnlKnown.toFixed(2)+".");
  lines.push("","","### Combined portfolio valuation (MYR)");
  if(computedReport.combinedPortfolio.valuationComplete&&computedReport.combinedPortfolio.totalValueMyr!==null){
   lines.push("- **Combined NAV: MYR "+computedReport.combinedPortfolio.totalValueMyr.toFixed(2)+"**");
   lines.push("- Invested value: MYR "+(computedReport.combinedPortfolio.investedValueMyr??0).toFixed(2)+"; cash value: MYR "+(computedReport.combinedPortfolio.cashValueMyr??0).toFixed(2)+"; cash weight: "+(computedReport.combinedPortfolio.cashWeightPct===null?"N/A":computedReport.combinedPortfolio.cashWeightPct.toFixed(2)+"%")+".");
   if(computedReport.combinedPerformance){const performance=computedReport.combinedPerformance;lines.push("- Combined cost basis: MYR "+(performance.costBasisMyr===null?"N/A":performance.costBasisMyr.toFixed(2))+"; unrealised P/L: MYR "+(performance.unrealizedPnlMyr===null?"N/A":performance.unrealizedPnlMyr.toFixed(2))+" ("+(performance.unrealizedReturnPct===null?"N/A":performance.unrealizedReturnPct.toFixed(2)+"%")+"); realised P/L known: MYR "+(performance.realizedPnlKnownMyr===null?"N/A":performance.realizedPnlKnownMyr.toFixed(2))+" ("+(performance.realizedPnlComplete?"complete history":"partial history")+").");}
   if(computedReport.combinedPortfolio.usdMyrRate!==null)lines.push("- USD/MYR rate used: "+computedReport.combinedPortfolio.usdMyrRate.toFixed(4)+".");
   if(computedReport.combinedRisk)lines.push("- Combined worst-case stop loss after gain offsets: MYR "+(computedReport.combinedRisk.worstCaseLoss??0).toFixed(2)+" ("+(computedReport.combinedRisk.worstCaseLossPct===null?"N/A":computedReport.combinedRisk.worstCaseLossPct.toFixed(2)+"% of NAV")+").");
   lines.push("- All portfolio-wide concentration, stop-risk and position-sizing limits use this MYR basis. Native wallet balances are not transferred or converted.");
  }else lines.push("- Combined NAV withheld because a holding valuation or validated USD/MYR rate is missing.");
if(failures.length) lines.push("","Market-data notes: "+failures.join("; ")+".");
 if(!rows.length) lines.push("","No holdings yet.");
 lines.push("","Technical indicators use daily OHLCV candles ordered oldest to newest. The standard model uses ATR(14), RSI(14), 20-bar swing levels and Bollinger/SMA resistance. With fewer than 20 bars, provisional management uses the explicitly labelled adaptive ATR, RSI and swing periods; fewer than five bars still withholds a bracket. Anchored VWAP is shown only when valid volume exists for every available session. The legacy bracket 52-week high uses the existing 200-bar threshold. The separate v2 52-week high/low uses a true 252-bar high/low and remains unavailable before 252 daily bars. The indicative gain-lock reference is 50% of current unrealised gain above average cost, rounded down to the instrument tick. It recalculates from the latest close and is not a realised gain, guaranteed protection, persisted stop or high-watermark trailing stop. Stop vs avg cost is signed: a positive value means the stop remains above cost. The simple signal is a rule count, not a buy/sell recommendation. These are educational reference levels, not order instructions.","","Realised P/L is shown only when the stored transaction history reconciles to the current quantity and average cost. Imported positions without a complete trade history are marked incomplete.");
  const fallbackText=lines.join("\n");
  return reportFormatter?reportFormatter(computedReport,fallbackText):fallbackText;
}
 case"newpos":{try{await db.prepare("INSERT INTO holdings(ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,vol_class,updated_at) VALUES(?,?,?,?,?,0,0,'normal',?)").bind(command.ticker,command.yahooSymbol,command.name,command.assetType,command.currency,stamp()).run()}catch{throw new CommandInputError(`Could not create ${command.ticker}. It may already exist; use /holdings to check.`)}return `Created ${command.ticker} (${command.name}) as ${command.assetType}, currency ${command.currency}.`}

 case"add":{
  const h=await one(db,command.ticker);if(!h)missing(command.ticker);
  const now=stamp();
  const tradeFx=h.currency==="USD"&&cache?await getUsdMyrRate(cache).catch(()=>null):null;
  const result=await db.batch([
   db.prepare("UPDATE holdings SET avg_cost=((qty*avg_cost)+(?*?)+?)/(qty+?),qty=qty+?,updated_at=? WHERE ticker=?").bind(command.qty,command.price,command.fee,command.qty,command.qty,now,command.ticker),
   db.prepare("INSERT INTO transactions(ticker,side,qty,price,fee,ts,currency,usd_myr_rate) SELECT ?,'buy',?,?,?,?,?,? WHERE changes()>0").bind(command.ticker,command.qty,command.price,command.fee,now,h.currency,tradeFx?.rate??null),
   db.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts) SELECT ?,'trade_buy',-(?*?+?),?,?,? WHERE changes()>0").bind(h.currency,command.qty,command.price,command.fee,"Buy "+command.ticker,command.ticker,now),
  ]);
  if((result[0]?.meta?.changes??0)!==1)throw new CommandInputError("The buy could not be recorded. Please retry.");
  const updated=await one(db,command.ticker);
  return "Bought "+command.qty+" "+command.ticker+" at "+h.currency+" "+command.price.toFixed(4)+". New quantity: "+updated?.qty+"; weighted average cost: "+updated?.avg_cost.toFixed(4)+". Cash ledger updated.";
 }
 case"sell":{
  const h=await one(db,command.ticker);if(!h)missing(command.ticker);
  const instrument=await db.prepare("SELECT sellable FROM instrument_config WHERE ticker=?").bind(command.ticker).first<{sellable:number}>();
  if(instrument?.sellable===0)throw new CommandInputError(command.ticker+" is marked non-sellable. Sembang will not record a sell or redemption for this holding.");
  if(command.qty>h.qty)throw new CommandInputError("Cannot sell "+command.qty+"; current quantity is "+h.qty+".");
  const now=stamp();
  const tradeFx=h.currency==="USD"&&cache?await getUsdMyrRate(cache).catch(()=>null):null;
  const result=await db.batch([
   db.prepare("UPDATE holdings SET qty=qty-?,updated_at=? WHERE ticker=? AND qty>=?").bind(command.qty,now,command.ticker,command.qty),
   db.prepare("INSERT INTO transactions(ticker,side,qty,price,fee,ts,currency,usd_myr_rate) SELECT ?,'sell',?,?,?,?,?,? WHERE changes()>0").bind(command.ticker,command.qty,command.price,command.fee,now,h.currency,tradeFx?.rate??null),
   db.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts) SELECT ?,'trade_sell',(?*?-?),?,?,? WHERE changes()>0").bind(h.currency,command.qty,command.price,command.fee,"Sell "+command.ticker,command.ticker,now),
   db.prepare("DELETE FROM holdings WHERE ticker=? AND qty<=0").bind(command.ticker),
   db.prepare("DELETE FROM position_trailing_state WHERE ticker=? AND NOT EXISTS (SELECT 1 FROM holdings WHERE ticker=?)").bind(command.ticker,command.ticker),
  ]);
  if((result[0]?.meta?.changes??0)!==1)throw new CommandInputError("The sell was not recorded. Quantity may have changed; check /holdings.");
  const updated=await one(db,command.ticker);
  return updated?"Sold "+command.qty+" "+command.ticker+". Remaining quantity: "+updated.qty+"; average cost remains "+updated.avg_cost.toFixed(4)+". Cash ledger updated.":"Sold "+command.qty+" "+command.ticker+". The position is now closed and removed from holdings. Cash ledger updated.";
 }
 case"fxrate":{
  const row=await db.prepare("SELECT t.id,t.ticker,t.currency,t.usd_myr_rate,h.currency AS holding_currency FROM transactions t LEFT JOIN holdings h ON h.ticker=t.ticker WHERE t.id=?").bind(command.transactionId).first<{id:number;ticker:string;currency:"USD"|"MYR"|null;usd_myr_rate:number|null;holding_currency:"USD"|"MYR"|null}>();
  if(!row)throw new CommandInputError("Transaction "+command.transactionId+" was not found.");
  if((row.currency??row.holding_currency)!=="USD")throw new CommandInputError("Transaction "+command.transactionId+" is not identified as a USD trade.");
  if(row.usd_myr_rate!==null)throw new CommandInputError("A USD/MYR rate is already recorded for transaction "+command.transactionId+".");
  const result=await db.prepare("UPDATE transactions SET currency='USD',usd_myr_rate=? WHERE id=? AND usd_myr_rate IS NULL").bind(command.rate,command.transactionId).run();
  if((result.meta?.changes??0)!==1)throw new CommandInputError("The manual FX rate was not saved. Refresh the activity list and retry.");
  return "Saved manual USD/MYR rate "+command.rate.toFixed(4)+" for "+row.ticker+" transaction #"+command.transactionId+".";
 }
 case"holdings":{const result=await db.prepare("SELECT ticker,name,asset_type,currency,qty,avg_cost,manual_price FROM holdings ORDER BY ticker").all<Holding>();const rows=result.results??[];if(!rows.length)return "No holdings yet. Create a position with /newpos, then record a purchase with /add.";const lines=["Ticker | Name | Type | CCY | Qty | Avg cost | Manual price","--- | --- | --- | --- | ---: | ---: | ---:"];for(const h of rows)lines.push(`${h.ticker} | ${h.name} | ${h.asset_type} | ${h.currency} | ${h.qty} | ${h.avg_cost.toFixed(4)} | ${h.manual_price??"-"}`);const cashRows=await db.prepare("SELECT currency,COALESCE(SUM(amount),0) AS amount FROM cash_movements GROUP BY currency").all<{currency:string;amount:number}>();const cash=new Map((cashRows.results??[]).map(x=>[x.currency,String(x.amount)]));lines.push("","Cash: USD "+(cash.get("USD")??"0")+" | MYR "+(cash.get("MYR")??"0"));return lines.join("\n")}
 case"instrument":{
  const holding=await one(db,command.ticker);if(!holding)missing(command.ticker);
  const existing=await db.prepare("SELECT ticker,asset_type,sellable,lot_size,fractional,min_order_value,strategy,sector,benchmark,next_event_date,notes,updated_at FROM instrument_config WHERE ticker=?").bind(command.ticker).first<InstrumentConfigRow>();
  const base=existing?fromInstrumentConfigRow(existing):defaultInstrumentConfig({ticker:holding.ticker,assetType:holding.asset_type as "equity"|"etf"|"mmf",currency:holding.currency as "USD"|"MYR"});
  const validation=validateInstrumentConfigUpdate(command.updates);if(validation)throw new CommandInputError(validation);
  const config=mergeInstrumentConfig(base,command.updates);
  if(!Object.keys(command.updates).length)return [
   "Instrument configuration: "+config.ticker,
   "Asset type: "+config.assetType,
   "Sellable: "+config.sellable,
   "Lot size: "+(config.lotSize??"not configured"),
   "Fractional: "+config.fractional,
   "Minimum order value: "+(config.minOrderValue??"not configured"),
   "Strategy: "+config.strategy,
   "Sector: "+(config.sector??"not set"),
   "Benchmark: "+(config.benchmark??"not set"),
   "Next event: "+(config.nextEventDate??"not set"),
   "Notes: "+(config.notes??"not set")
  ].join("\\n");
  const updatedAt=stamp();
  await db.prepare("INSERT INTO instrument_config (ticker,asset_type,sellable,lot_size,fractional,min_order_value,strategy,sector,benchmark,next_event_date,notes,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ticker) DO UPDATE SET sellable=excluded.sellable,lot_size=excluded.lot_size,fractional=excluded.fractional,min_order_value=excluded.min_order_value,strategy=excluded.strategy,sector=excluded.sector,benchmark=excluded.benchmark,next_event_date=excluded.next_event_date,notes=excluded.notes,updated_at=excluded.updated_at")
   .bind(config.ticker,holding.asset_type,config.sellable?1:0,config.lotSize,config.fractional?1:0,config.minOrderValue,config.strategy,config.sector,config.benchmark,config.nextEventDate,config.notes,updatedAt).run();
  return "Updated instrument configuration for "+config.ticker+". Existing position quantity, cost basis and recommendations are unchanged.";
 }
 case"nav":{const result=await db.prepare("UPDATE holdings SET manual_price=?,updated_at=? WHERE ticker=? AND asset_type='mmf'").bind(command.price,stamp(),command.ticker).run();if((result.meta?.changes??0)!==1)throw new CommandInputError(`${command.ticker} was not updated. /nav only applies to an existing money-market fund.`);return `Updated ${command.ticker} manual NAV to ${command.price.toFixed(4)}.`}

 case"cash":{
  const current=await db.prepare("SELECT COALESCE(SUM(amount),0) AS amount FROM cash_movements WHERE currency=?").bind(command.currency).first<{amount:number}>();
  const delta=command.amount-(current?.amount??0);
  if(Math.abs(delta)>1e-8)await db.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,ts) VALUES(?,'adjustment',?,?,?)").bind(command.currency,delta,"Balance adjustment via /cash command",stamp()).run();
  return "Cash balance adjusted to "+command.currency+" "+command.amount.toFixed(2)+". The difference is recorded in the cash ledger.";
 }
 case"import":{const statements=command.rows.map(r=>db.prepare("INSERT INTO holdings(ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,vol_class,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(ticker) DO UPDATE SET yahoo_symbol=excluded.yahoo_symbol,name=excluded.name,asset_type=excluded.asset_type,currency=excluded.currency,qty=excluded.qty,avg_cost=excluded.avg_cost,manual_price=NULL,vol_class=excluded.vol_class,updated_at=excluded.updated_at").bind(r.ticker,r.yahooSymbol,r.name,r.assetType,r.currency,r.qty,r.avgCost,r.volClass,stamp()));await db.batch(statements);return `Imported ${command.rows.length} holdings. Existing matching tickers were replaced with the imported quantities and average costs.`}
 case"unknown":throw new CommandInputError("Unknown command. Use /help to see the available commands.");
 }
}

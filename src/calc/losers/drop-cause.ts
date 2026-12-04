export interface LoserCandle {
  date?: string;
  open?: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
export type DropCause = "market_wide" | "gap_event" | "drift_selloff" | "capitulation" | "large_unexplained" | "unclassified";
export interface DropCauseResult {
  dropCause: DropCause; retDay: number | null; gapPct: number | null; intradayPct: number | null;
  gapShare: number | null; relVolume: number | null; beta60: number | null; marketRetDay: number | null;
  residual: number | null; residualZ: number | null; drawdown20: number | null; atrPct: number | null;
  benchmarkAvailable: boolean; reason: string;
}
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
const clamp01=(value:number):number=>Math.max(0,Math.min(1,value));
function mean(values:number[]):number|null{return values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;}
function sampleStd(values:number[]):number|null{if(values.length<2)return null;const average=mean(values)!;return Math.sqrt(values.reduce((sum,value)=>sum+(value-average)**2,0)/(values.length-1));}
function returnsByDate(candles:LoserCandle[]):Map<string,number>{
 const result=new Map<string,number>();
 for(let i=1;i<candles.length;i++){const current=candles[i],previous=candles[i-1];if(!current.date||!previous.date||!finite(current.close)||!finite(previous.close)||previous.close<=0)continue;result.set(current.date,current.close/previous.close-1);}
 return result;
}
function atrPercent(candles:LoserCandle[]):number|null{
 if(candles.length<15)return null;
 const ranges=candles.slice(-14).map((candle,index)=>{const previousClose=candles[candles.length-14+index-1]?.close;return finite(previousClose)?Math.max(candle.high-candle.low,Math.abs(candle.high-previousClose),Math.abs(candle.low-previousClose)):candle.high-candle.low;});
 const atr=mean(ranges),close=candles[candles.length-1].close;return atr!==null&&finite(close)&&close>0?atr/close:null;
}
/** Candle-only drop classification. Missing benchmark/beta never implies a safe decline. */
export function classifyDropCause(stock:LoserCandle[],benchmark:LoserCandle[]|null):DropCauseResult{
 const empty:DropCauseResult={dropCause:"unclassified",retDay:null,gapPct:null,intradayPct:null,gapShare:null,relVolume:null,beta60:null,marketRetDay:null,residual:null,residualZ:null,drawdown20:null,atrPct:null,benchmarkAvailable:false,reason:"Insufficient candle history or invalid latest candle."};
 if(stock.length<60)return empty;
 const latest=stock[stock.length-1],previous=stock[stock.length-2];
 if(!finite(latest.close)||!finite(previous.close)||previous.close<=0||!finite(latest.high)||!finite(latest.low)||latest.high<latest.low)return empty;
 const retDay=latest.close/previous.close-1,gapPct=finite(latest.open)?latest.open/previous.close-1:null;
 const intradayPct=finite(latest.open)&&latest.open>0?latest.close/latest.open-1:null;
 const gapShare=gapPct!==null&&retDay<0?clamp01(gapPct/retDay):null;
 const priorVolumes=stock.slice(-21,-1).map(candle=>candle.volume).filter(finite),averageVolume=priorVolumes.length===20?mean(priorVolumes):null;
 const relVolume=averageVolume!==null&&averageVolume>0&&finite(latest.volume)?latest.volume/averageVolume:null;
 const priorHigh=Math.max(...stock.slice(-20).map(candle=>candle.high)),drawdown20=priorHigh>0?latest.close/priorHigh-1:null,atrPct=atrPercent(stock);
 if(benchmark&&benchmark.length>=40){
  const stockReturns=returnsByDate(stock),marketReturns=returnsByDate(benchmark);
  const aligned=[...stockReturns.entries()].filter(([date])=>marketReturns.has(date)).map(([date,stockReturn])=>({stockReturn,marketReturn:marketReturns.get(date)!})).slice(-60);
  const currentMarket=latest.date?marketReturns.get(latest.date)??null:null;
  if(aligned.length>=40&&currentMarket!==null){
   const historical=aligned.slice(0,-1),marketMean=mean(historical.map(pair=>pair.marketReturn)),stockMean=mean(historical.map(pair=>pair.stockReturn));
   const variance=marketMean===null?null:mean(historical.map(pair=>(pair.marketReturn-marketMean)**2));
   const covariance=marketMean===null||stockMean===null?null:mean(historical.map(pair=>(pair.stockReturn-stockMean)*(pair.marketReturn-marketMean)));
   const beta60=variance!==null&&variance>0&&covariance!==null?covariance/variance:null;
   if(beta60!==null&&Number.isFinite(beta60)){
    const residuals=historical.map(pair=>pair.stockReturn-beta60*pair.marketReturn),residualStd=sampleStd(residuals);
    const residual=retDay-beta60*currentMarket,residualZ=residualStd!==null&&residualStd>0?residual/residualStd:null;
    if(residualZ!==null&&Number.isFinite(residualZ)){
     let dropCause:DropCause="unclassified",reason="Residual decline does not meet a defined cause threshold.";
     if(residualZ> -1.5){dropCause="market_wide";reason="Benchmark movement explains most of the daily decline.";}
     else if(residualZ<=-2&&gapShare!==null&&gapShare>=0.7&&relVolume!==null&&relVolume>=2){dropCause="gap_event";reason="A large opening gap and elevated volume explain most of the decline.";}
     else if(residualZ<=-2&&relVolume!==null&&relVolume>=3&&latest.high>latest.low&&(latest.close-latest.low)/(latest.high-latest.low)<=0.25){dropCause="capitulation";reason="Exceptional relative decline, volume spike and close near the day's low.";}
     else if(residualZ<=-2&&gapShare!==null&&gapShare<0.5&&relVolume!==null&&relVolume<1.5){dropCause="drift_selloff";reason="A residual decline developed without a dominant opening gap or volume spike.";}
     return {dropCause,retDay,gapPct,intradayPct,gapShare,relVolume,beta60,marketRetDay:currentMarket,residual,residualZ,drawdown20,atrPct,benchmarkAvailable:true,reason};
    }
   }
  }
 }
 const dropCause:DropCause=atrPct!==null&&retDay<=-2*atrPct?"large_unexplained":"unclassified";
 return {dropCause,retDay,gapPct,intradayPct,gapShare,relVolume,beta60:null,marketRetDay:null,residual:null,residualZ:null,drawdown20,atrPct,benchmarkAvailable:false,reason:dropCause==="large_unexplained"?"Benchmark or beta unavailable; decline exceeds two ATR and remains unexplained.":"Benchmark or beta unavailable; no reassuring classification is inferred."};
}

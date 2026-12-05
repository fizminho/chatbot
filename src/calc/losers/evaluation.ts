export interface LoserEvaluationRow {
  market: "US" | "MY";
  verdict: string;
  dropCause: string | null;
  horizonDays: 5 | 10 | 20;
  excessPct: number | null;
  maePct: number | null;
  maeVsStopPct: number | null;
  stopHit: boolean | null;
  /** Baseline-only rows contribute to in_pool averages, never to a verdict bucket. */
  baselineOnly?: boolean;
}
export interface LoserEvaluationBucket {
  market: "US" | "MY";
  verdict: string;
  dropCause: string | null;
  horizonDays: 5 | 10 | 20;
  n: number;
  status: "ready" | "insufficient_sample";
  meanExcessPct: number | null;
  medianExcessPct: number | null;
  hitRatePct: number | null;
  meanMaePct: number | null;
  meanMaeVsStopPct: number | null;
  stopHitRatePct: number | null;
  baselineN: number;
  baselineMeanExcessPct: number | null;
  excessVsBaselinePct: number | null;
}
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
function mean(values:number[]):number|null{return values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;}
function median(values:number[]):number|null{
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
/** Live journal evaluation only. Buckets below 30 completed benchmark outcomes expose no performance metrics. */
export function buildLoserEvaluation(rows:LoserEvaluationRow[]):LoserEvaluationBucket[]{
 const baseline=new Map<string,number[]>();
 for(const row of rows){
  if(!finite(row.excessPct))continue;
  const key=row.market+":"+row.horizonDays;
  const values=baseline.get(key)??[];values.push(row.excessPct);baseline.set(key,values);
 }
 const groups=new Map<string,LoserEvaluationRow[]>();
 for(const row of rows){
  if(row.baselineOnly===true||![5,10,20].includes(row.horizonDays)||!finite(row.excessPct))continue;
  const key=[row.market,row.verdict,row.dropCause??"unknown",row.horizonDays].join(":");
  const values=groups.get(key)??[];values.push(row);groups.set(key,values);
 }
 return [...groups.entries()].map(([key,group])=>{
  const [market,verdict,cause,horizonText]=key.split(":");
  const horizonDays=Number(horizonText) as 5|10|20;
  const excess=group.map(row=>row.excessPct).filter(finite);
  const mae=group.map(row=>row.maePct).filter(finite);
  const maeVsStop=group.map(row=>row.maeVsStopPct).filter(finite);
  const stopHits=group.map(row=>row.stopHit).filter((value):value is boolean=>typeof value==="boolean");
  const baselineValues=baseline.get(market+":"+horizonDays)??[];
  const ready=excess.length>=30;
  const baselineReady=baselineValues.length>=30;
  const baselineMean=baselineReady?mean(baselineValues):null;
  const average=ready?mean(excess):null;
  return {
   market:market as "US"|"MY",verdict,dropCause:cause==="unknown"?null:cause,horizonDays,n:excess.length,
   status:ready?"ready" as const:"insufficient_sample" as const,
   meanExcessPct:ready?average:null,medianExcessPct:ready?median(excess):null,
   hitRatePct:ready?excess.filter(value=>value>0).length/excess.length*100:null,
   meanMaePct:ready?mean(mae):null,
   meanMaeVsStopPct:ready?mean(maeVsStop):null,
   stopHitRatePct:ready&&stopHits.length?stopHits.filter(Boolean).length/stopHits.length*100:null,
   baselineN:baselineValues.length,baselineMeanExcessPct:baselineMean,
   excessVsBaselinePct:ready&&baselineMean!==null&&average!==null?average-baselineMean:null,
  };
 }).sort((a,b)=>a.market.localeCompare(b.market)||a.horizonDays-b.horizonDays||a.verdict.localeCompare(b.verdict)||(a.dropCause??"").localeCompare(b.dropCause??""));
}

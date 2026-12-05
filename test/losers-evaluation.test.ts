import {describe,expect,it} from "vitest";
import {buildLoserEvaluation,type LoserEvaluationRow} from "../src/calc/losers/evaluation";

function rows(count:number,verdict:string,excess:number):LoserEvaluationRow[]{
 return Array.from({length:count},()=>({market:"US",verdict,dropCause:"market_wide",horizonDays:5,excessPct:excess,maePct:-3,maeVsStopPct:1,stopHit:false}));
}
describe("Daily Losers live journal evaluation",()=>{
 it("withholds all performance metrics below the 30-observation threshold",()=>{
  const result=buildLoserEvaluation(rows(29,"candidate_stabilising",2));
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({status:"insufficient_sample",n:29,meanExcessPct:null,medianExcessPct:null,hitRatePct:null,meanMaePct:null,stopHitRatePct:null});
 });
 it("compares verdict buckets with the full in_pool decliner baseline",()=>{
  const result=buildLoserEvaluation([...rows(30,"candidate_stabilising",2),...rows(30,"watch_only",-.5)]);
  const candidate=result.find(row=>row.verdict==="candidate_stabilising")!;
  expect(candidate).toMatchObject({status:"ready",n:30,meanExcessPct:2,medianExcessPct:2,hitRatePct:100,meanMaePct:-3,meanMaeVsStopPct:1,stopHitRatePct:0,baselineN:60,baselineMeanExcessPct:.75,excessVsBaselinePct:1.25});
 });
 it("keeps baseline-only pool rows in the benchmark but out of verdict buckets",()=>{
  const baselineOnly=rows(30,"watch_only",0).map(row=>({...row,baselineOnly:true}));
  const result=buildLoserEvaluation([...rows(30,"candidate_stabilising",2),...rows(30,"watch_only",-1),...baselineOnly]);
  expect(result).toHaveLength(2);
  const candidate=result.find(row=>row.verdict==="candidate_stabilising")!;
  const watch=result.find(row=>row.verdict==="watch_only")!;
  expect(candidate).toMatchObject({n:30,baselineN:90,baselineMeanExcessPct:1/3,excessVsBaselinePct:5/3});
  expect(watch).toMatchObject({n:30,baselineN:90,meanExcessPct:-1});
 });
 it("keeps markets and horizons in separate baseline cohorts",()=>{
  const rows2=[...rows(30,"candidate_stabilising",1),...rows(30,"candidate_stabilising",9).map(row=>({...row,market:"MY" as const}))];
  const result=buildLoserEvaluation(rows2);
  expect(result).toHaveLength(2);
  expect(result.every(row=>row.baselineN===30&&row.excessVsBaselinePct===0)).toBe(true);
 });
});

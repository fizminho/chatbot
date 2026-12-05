import {describe,expect,it} from "vitest";
import {calculateHistoricalTechnicalTimeline} from "../src/calc/historical-technical-replay";
function bars(count:number){
 const rows=[];
 for(let i=0;i<count;i++){
  const close=50+i*0.18+Math.sin(i/5)*1.8;
  rows.push({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),open:close-0.2,high:close+0.8,low:close-0.9,close,volume:1000+(i%7)*120});
 }
 return rows;
}
describe("historical technical replay",()=>{
 it("rebuilds point-in-time snapshots and never includes later sessions",()=>{
  const all=bars(180),entry=all[120].date!,exit=all[130].date!;
  const result=calculateHistoricalTechnicalTimeline(all,entry,exit);
  expect(result.evaluatedSessions).toBe(11);
  expect(result.firstEvaluatedDate).toBe(entry);
  expect(result.lastEvaluatedDate).toBe(exit);
  const changedFuture=all.map((c,i)=>i>125?{...c,close:c.close*3,high:c.high*3,low:c.low*3,open:c.open!*3}:c);
  const changed=calculateHistoricalTechnicalTimeline(changedFuture,entry,all[125].date!);
  const original=calculateHistoricalTechnicalTimeline(all,entry,all[125].date!);
  expect(changed.snapshots).toEqual(original.snapshots);
 });
 it("uses pre-entry history to confirm the first in-window regime",()=>{
  const all=bars(180),entry=all[120].date!;
  const full=calculateHistoricalTechnicalTimeline(all,entry,all[122].date!);
  const truncated=calculateHistoricalTechnicalTimeline(all.slice(120),entry,all[122].date!);
  expect(full.snapshots[0].barsAvailable).toBe(121);
  expect(truncated.snapshots[0].barsAvailable).toBe(1);
  expect(full.snapshots[0].regime).not.toBe(truncated.snapshots[0].regime);
 });
 it("keeps unavailable regimes and scores explicit for short history",()=>{
  const short=bars(20),result=calculateHistoricalTechnicalTimeline(short,short[15].date!,short[19].date!);
  expect(result.snapshots.every(row=>row.regime==="UNKNOWN"&&row.technicalScore===null&&row.posture==="insufficient_data")).toBe(true);
 });
 it("rejects invalid date order and excessive replay windows",()=>{
  const all=bars(300);
  expect(()=>calculateHistoricalTechnicalTimeline(all,all[5].date!,all[4].date!)).toThrow();
  expect(()=>calculateHistoricalTechnicalTimeline(all,all[0].date!,all[299].date!)).toThrow();
 });
});

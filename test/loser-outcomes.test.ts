import { describe, expect, it } from "vitest";
import { calculateLoserOutcomes } from "../src/calc/losers/outcomes";
import type { Candle } from "../src/calc/indicators";

const stock: Candle[] = Array.from({length:22},(_,i)=>({
  date:new Date(Date.UTC(2026,11,5+i)).toISOString().slice(0,10),
  high:102+i,low:98+i,close:101+i,volume:1000,
}));
const benchmark: Candle[] = [
  {date:"2026-12-04",high:100,low:100,close:100},
  ...Array.from({length:22},(_,i)=>({date:new Date(Date.UTC(2026,11,5+i)).toISOString().slice(0,10),high:100.2+i*.2,low:99.2+i*.2,close:100.2+i*.2})),
];

describe("Daily Losers forward outcomes",()=>{
  it("uses only candles strictly after the decision date",()=>{
    const result=calculateLoserOutcomes({asOfDate:"2026-12-04",decisionClose:100,stop:95,stockCandles:[{date:"2026-12-04",high:100,low:80,close:90},...stock],benchmarkCandles:benchmark,resolvedAt:"2026-12-31T00:00:00.000Z"});
    expect(result.find(row=>row.horizonDays===1)?.fwdReturnPct).toBeCloseTo(1);
    expect(result.find(row=>row.horizonDays===1)?.stopHit).toBe(false);
  });
  it("calculates 1/5/10/20 trading-bar return, excess, MAE, MFE and stop hit",()=>{
    const result=calculateLoserOutcomes({asOfDate:"2026-12-04",decisionClose:100,stop:99,stockCandles:stock,benchmarkCandles:benchmark,resolvedAt:"2026-12-31T00:00:00.000Z"});
    expect(result.map(row=>row.horizonDays)).toEqual([1,5,10,20]);
    expect(result[0].fwdReturnPct).toBeCloseTo(1);
    expect(result[0].fwdExcessVsBenchmarkPct).toBeCloseTo(.8);
    expect(result[0].maePct).toBeCloseTo(-2);
    expect(result[0].mfePct).toBeCloseTo(2);
    expect(result[0].stopHit).toBe(true);
  });
  it("withholds benchmark excess when matching benchmark dates are unavailable",()=>{
    const result=calculateLoserOutcomes({asOfDate:"2026-12-04",decisionClose:100,stop:null,stockCandles:stock,benchmarkCandles:[],resolvedAt:"2026-12-31T00:00:00.000Z"});
    expect(result[0].fwdExcessVsBenchmarkPct).toBeNull();
    expect(result[0].stopHit).toBeNull();
  });
  it("does not fabricate outcomes when the requested horizon is not complete",()=>{
    const result=calculateLoserOutcomes({asOfDate:"2026-12-04",decisionClose:100,stop:95,stockCandles:stock.slice(0,4),benchmarkCandles:benchmark});
    expect(result.map(row=>row.horizonDays)).toEqual([1]);
  });
});

import { describe, expect, it } from "vitest";
import { buildLosersAssessment, getLoserGapBuffer, getLoserStopAnchorLow } from "../src/calc/losers/assessment";
import type { Candle } from "../src/calc/indicators";

function rising(count=230):Candle[]{
  return Array.from({length:count},(_,i)=>{
    const close=30+i*.15;
    return {date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),open:close,high:close+1,low:close-1,close,volume:1000};
  });
}
describe("Daily Losers assessment composition",()=>{
  it("anchors loser stops below the lowest low of the latest five sessions",()=>{
    const candles=rising(10);
    candles[5].low=22;
    candles[6].low=21;
    candles[7].low=19;
    candles[8].low=20;
    candles[9].low=23;
    expect(getLoserStopAnchorLow(candles)).toBe(19);
    candles[9].low=Number.NaN;
    expect(getLoserStopAnchorLow(candles)).toBeNull();
  });
  it("uses half the historical 95th-percentile overnight gap as a price buffer",()=>{
    expect(getLoserGapBuffer(100,4)).toBe(2);
    expect(getLoserGapBuffer(100,null)).toBe(0);
    expect(getLoserGapBuffer(100,-1)).toBe(0);
  });

  it("returns insufficient data before calculating a candidate",()=>{
    const result=buildLosersAssessment({market:"US",candles:rising(59),benchmarkCandles:null,exchangeName:"NMS",fullExchangeName:"NASDAQ",liquidityPassed:true,materialNegativeNews:null});
    expect(result.status).toBe("insufficient_data");
    expect(result.plan.losersVerdict).toBe("insufficient_data");
  });
  it("does not infer a reassuring drop cause without a benchmark",()=>{
    const candles=rising();
    const latest=candles[candles.length-1],previous=candles[candles.length-2];
    candles[candles.length-1]={...latest,open:previous.close,high:previous.close,low:previous.close*.94,close:previous.close*.95};
    const result=buildLosersAssessment({market:"US",candles,benchmarkCandles:null,exchangeName:"NMS",fullExchangeName:"NASDAQ",liquidityPassed:true,materialNegativeNews:null});
    expect(result.drop.benchmarkAvailable).toBe(false);
    expect(["unclassified","large_unexplained"]).toContain(result.drop.dropCause);
    expect(["watch_only","insufficient_data"]).toContain(result.plan.losersVerdict);
  });
  it("withholds US structural levels when Yahoo exchange identity is unknown",()=>{
    const result=buildLosersAssessment({market:"US",candles:rising(),benchmarkCandles:null,exchangeName:null,fullExchangeName:null,liquidityPassed:true,materialNegativeNews:false});
    expect(result.bracket.status).toBe("insufficient_data");
    expect(result.bracket.tickSize).toBeNull();
  });
  it("keeps regime candidate separate from confirmed regime without prior snapshot",()=>{
    const result=buildLosersAssessment({market:"MY",candles:rising(),benchmarkCandles:null,exchangeName:"KLS",fullExchangeName:"Bursa Malaysia",liquidityPassed:true,materialNegativeNews:false});
    expect(result.regimeConfirmed).toBe(false);
    expect(result.regime).toBe("UNKNOWN");
    expect(result.notes.some(note=>note.includes("unconfirmed"))).toBe(true);
  });
  it("confirms a regime only when the prior consecutive-close evidence matches",()=>{
    const base={market:"US" as const,candles:rising(),benchmarkCandles:null,exchangeName:"NMS",fullExchangeName:"NASDAQ",liquidityPassed:true,materialNegativeNews:false};
    const first=buildLosersAssessment(base);
    expect(first.regimeCandidate).toBe("TREND_UP");
    expect(first.regimeConfirmed).toBe(false);
    expect(first.regimeEvidence).not.toBeNull();
    const second=buildLosersAssessment({...base,previousRegimeInput:first.regimeEvidence});
    expect(second.regimeConfirmed).toBe(true);
    expect(second.regime).toBe("TREND_UP");
  });
  it("does not upgrade cause-specific candidates when news evidence is unavailable",()=>{
    const candles=rising();
    const latest=candles[candles.length-1],previous=candles[candles.length-2];
    candles[candles.length-1]={...latest,open:previous.close*.90,high:previous.close*.91,low:previous.close*.88,close:previous.close*.89,volume:5000};
    const result=buildLosersAssessment({market:"MY",candles,benchmarkCandles:null,exchangeName:"KLS",fullExchangeName:"Bursa Malaysia",liquidityPassed:true,materialNegativeNews:null});
    expect(["watch_only","avoid_falling_knife","insufficient_data"]).toContain(result.plan.losersVerdict);
    expect(result.plan.losersVerdict).not.toBe("candidate_stabilising");
  });
});

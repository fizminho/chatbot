import { describe, expect, it } from "vitest";
import { calculateBracketV2 } from "../src/calc/brackets-v2";
import { classifyTickMarket, getPriceTick } from "../src/calc/ticks";
import type { Candle } from "../src/calc/indicators";

function candles(count=80): Candle[] {
  return Array.from({length:count},(_,i)=>{
    const close=100+i*0.2+Math.sin(i/3)*0.3;
    return {open:close-0.1,high:close+0.5,low:close-0.5,close,volume:1000};
  });
}
const base={assetType:"equity" as const,currency:"USD" as const,last:130,averageCost:105,atr14:2,swingLow20:110,candles:candles(),indicatorsV2:null,regime:"UNKNOWN" as const};

describe("brackets v2 reference levels",()=>{
  it("builds a structural stop and volatility-projection targets when price is at highs",()=>{
    const result=calculateBracketV2(base);
    expect(result.status).toBe("ready");
    expect(result.stopLoss).not.toBeNull();
    expect(result.stopLoss!).toBeLessThan(base.last!);
    expect(result.takeProfit1!).toBeGreaterThan(base.last!);
    expect(result.riskReward1).toBeGreaterThan(0);
    expect(result.targetMethod).toBe("volatility_projection");
    expect(result.breakevenWinRateGross).toBeCloseTo(1/(1+result.riskReward1!));
  });
  it("uses observed resistance only when it clears the minimum 0.75R distance",()=>{
    const data=candles();
    data[65]={...data[65],high:120};
    data[66]={...data[66],high:118};
    const result=calculateBracketV2({...base,last:115, candles:data});
    expect(result.resistanceCandidates.length).toBeGreaterThan(0);
    expect(result.takeProfit1!).toBeGreaterThan(115);
    expect(result.targetMethod).toBe("structure");
  });
  it("uses a measured-move projection from a confirmed 20-bar breakout",()=>{
    const flat=candles().map((c,i)=>({...c,high:i===40?115:i===79?111:100,low:i===79?108:90,close:i===79?110:95}));
    const result=calculateBracketV2({...base,last:110,averageCost:100,atr14:2,swingLow20:95,candles:flat,high52Week:140,regime:"TREND_UP"});
    expect(result.targetMethod).toBe("structure");
    expect(result.target2Method).toBe("measured_move");
    expect(result.takeProfit2).toBeGreaterThan(result.takeProfit1!);
  });
  it("caps a second target at the 52-week high",()=>{
    const flat=candles().map((c,i)=>({...c,high:i===65?115:100,low:90,close:95}));
    const result=calculateBracketV2({...base,last:110,averageCost:100,atr14:2,swingLow20:95,candles:flat,high52Week:120});
    expect(result.takeProfit2).toBeLessThanOrEqual(120);
  });
  it("returns no-clean-target when resistance exists but is too close",()=>{
    const data=candles();
    data[65]={...data[65],high:116};
    const result=calculateBracketV2({...base,last:115.8,candles:data,atr14:2,swingLow20:115.2});
    expect(result.status).toBe("no_clean_target");
  });
  it("uses the nearest weak resistance for open positions instead of hiding TP1",()=>{
    const data=candles();
    data[65]={...data[65],high:116};
    const input={...base,last:115.8,candles:data,atr14:2,swingLow20:115.2};
    const entry=calculateBracketV2({...input,targetPolicy:"entry"});
    const holding=calculateBracketV2({...input,targetPolicy:"holding"});
    expect(entry.status).toBe("no_clean_target");
    expect(holding.status).toBe("ready");
    expect(holding.takeProfit1).not.toBeNull();
    expect(holding.riskReward1).toBeLessThan(0.75);
    expect(holding.note).toContain("Open-position policy");
  });
  it("uses the latest confirmed higher low as the structural support reference",()=>{
    const data=Array.from({length:80},(_,i)=>({open:110,high:111,low:109,close:110,volume:1000}));
    data[30].low=100;
    data[60].low=108;
    data[79].low=105;
    const result=calculateBracketV2({...base,last:110,averageCost:100,atr14:2,swingLow20:105,candles:data});
    expect(result.recentHigherLow).toBe(108);
    expect(result.stopBasis).toBe("structure");
    expect(result.stopLoss).toBe(107.5);
  });
  it("uses gap buffer and identifies a binding max-loss cap",()=>{
    const result=calculateBracketV2({...base,last:100,atr14:10,swingLow20:50,p95AbsGapPct:5,maxLossPct:10});
    expect(result.lossCapBinding).toBe(true);
    expect(result.stopBasis).toBe("loss_cap");
    expect(result.stopLoss).toBeGreaterThanOrEqual(90);
  });
  it("withholds fee-adjusted breakeven when US stamp duty cannot be estimated without FX",()=>{
    const result=calculateBracketV2(base);
    expect(result.feeEstimateComplete).toBe(false);
    expect(result.breakevenWinRateNet).toBeNull();
  });
  it("calculates fee-adjusted breakeven when Moomoo fee inputs are complete",()=>{
    const result=calculateBracketV2({...base,currency:"MYR",last:8,averageCost:7.5,atr14:0.2,swingLow20:7,feeQuantity:100});
    expect(result.feeEstimateComplete).toBe(true);
    expect(result.breakevenWinRateNet).not.toBeNull();
  });
  it("includes US fees only when a valid USD/MYR rate is supplied",()=>{
    const result=calculateBracketV2({...base,usdMyrRate:4.5,feeQuantity:10});
    expect(result.feeEstimateComplete).toBe(true);
    expect(result.breakevenWinRateNet).not.toBeNull();
  });
  it("uses Bursa ordinary-share price bands and does not guess an unknown ETF subtype",()=>{
    expect(getPriceTick({currency:"MYR",price:0.8,assetType:"equity"}).size).toBe(0.005);
    expect(getPriceTick({currency:"MYR",price:12,assetType:"equity"}).size).toBe(0.02);
    expect(getPriceTick({currency:"MYR",price:2,assetType:"etf"}).size).toBeNull();
    expect(getPriceTick({currency:"MYR",price:2,assetType:"etf",bursaEtfClass:"equity"}).size).toBe(0.005);
    expect(getPriceTick({currency:"MYR",price:2,assetType:"etf",bursaEtfClass:"commodity"}).size).toBe(0.005);
    expect(getPriceTick({currency:"MYR",price:2,assetType:"etf",bursaEtfClass:"bond"}).size).toBe(0.001);
  });
  it("routes Yahoo OTC, Bursa dollar listings and unknown USD exchanges without guessing",()=>{
    expect(classifyTickMarket("USD","PNK","OTC Markets")).toBe("US_OTC");
    expect(classifyTickMarket("USD","KLS","Kuala Lumpur")).toBe("BURSA");
    expect(classifyTickMarket("USD",null,null)).toBe("UNKNOWN");
    expect(classifyTickMarket("USD","NasdaqGS","Nasdaq Global Select")).toBe("US_NMS");
    expect(getPriceTick({currency:"USD",price:10,assetType:"equity",market:"US_OTC"}).size).toBeNull();
    expect(getPriceTick({currency:"USD",price:10,assetType:"equity",market:"UNKNOWN"}).size).toBeNull();
    expect(getPriceTick({currency:"USD",price:10,assetType:"equity",market:"BURSA"}).size).toBe(0.02);
  });
  it("withholds v2 bracket levels for OTC and unknown USD listings",()=>{
    expect(calculateBracketV2({...base,market:"US_OTC"}).status).toBe("insufficient_data");
    expect(calculateBracketV2({...base,market:"UNKNOWN"}).status).toBe("insufficient_data");
  });
  it("classifies volatility using ATR percent and percentile overrides",()=>{
    expect(calculateBracketV2({...base,atr14:0.5,last:100,atrPctPercentile:90}).volatilityClass).toBe("high");
    expect(calculateBracketV2({...base,atr14:0.5,last:100,atrPctPercentile:10}).volatilityClass).toBe("low");
  });
  it("withholds a bracket for MMFs and insufficient history",()=>{
    expect(calculateBracketV2({...base,assetType:"mmf"}).status).toBe("cash_equivalent");
    expect(calculateBracketV2({...base,candles:[]}).status).toBe("insufficient_data");
  });
});

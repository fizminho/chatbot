import { describe, expect, it } from "vitest";
import { buildRiskV2Returns, calculatePortfolioRiskV2, type RiskV2PositionInput, type RiskV2ReturnPoint } from "../src/calc/portfolio-risk-v2";

function series(fn:(i:number)=>number,count=60,start="2026-01-01"):RiskV2ReturnPoint[]{
  const [year,month,day]=start.split("-").map(Number);
  const first=Date.UTC(year,month-1,day);
  return Array.from({length:count},(_,i)=>({
    date:new Date(first+i*86400000).toISOString().slice(0,10),
    returnPct:fn(i),
  }));
}
function fixture():RiskV2PositionInput[]{
  const a=series(i=>Math.sin(i*0.7)*0.8+0.15);
  const b=series(i=>(Math.sin(i*0.7)*0.8+0.15)*0.9+Math.cos(i*0.31)*0.1);
  const c=series(i=>Math.cos(i*0.43)*0.6-0.1);
  return [
    {ticker:"AAA",currency:"USD",marketValueMyr:300,returnsMyr:a,nativeReturns:a,stopExposureMyr:20},
    {ticker:"BBB",currency:"USD",marketValueMyr:300,returnsMyr:b,nativeReturns:b,stopExposureMyr:10},
    {ticker:"CCC",currency:"MYR",marketValueMyr:200,returnsMyr:c,nativeReturns:c,stopExposureMyr:5},
  ];
}
const benchmarks=[
  {currency:"USD" as const,returns:series(i=>Math.sin(i*0.7)*0.5+Math.cos(i*0.2)*0.2)},
  {currency:"MYR" as const,returns:series(i=>Math.cos(i*0.43)*0.4+Math.sin(i*0.2)*0.1)},
];

describe("portfolio risk V2",()=>{
  it("converts USD price history using the FX rate on each matching date",()=>{
    const prices=[{date:"2026-01-01",close:100},{date:"2026-01-02",close:100},{date:"2026-01-03",close:102}];
    const fx=[{date:"2026-01-01",myrPerUsd:4},{date:"2026-01-02",myrPerUsd:4.1},{date:"2026-01-03",myrPerUsd:4.1}];
    const converted=buildRiskV2Returns(prices,fx).map(x=>x.returnPct);
    const local=buildRiskV2Returns(prices).map(x=>x.returnPct);
    expect(converted).toHaveLength(2);
    expect(converted[0]).toBeCloseTo(2.5,8);
    expect(converted[1]).toBeCloseTo(2,8);
    expect(local).toHaveLength(2);
    expect(local[0]).toBeCloseTo(0,8);
    expect(local[1]).toBeCloseTo(2,8);
    expect(buildRiskV2Returns(prices,[fx[0],fx[2]])).toHaveLength(1);
  });


  it("calculates historical portfolio risk, correlated clusters, FX exposure and sizing flags",()=>{
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,
      positions:fixture(),benchmarks,
    });
    expect(result.status).toBe("ready");
    expect(result.observations).toBe(60);
    expect(result.portfolioVolatilityDailyPct).toBeGreaterThan(0);
    expect(result.portfolioVolatilityAnnualizedPct).toBeGreaterThan(result.portfolioVolatilityDailyPct!);
    expect(result.historicalVaR95OneDayPct).toBeGreaterThanOrEqual(0);
    expect(result.historicalES95OneDayPct).toBeGreaterThanOrEqual(result.historicalVaR95OneDayPct!);
    expect(result.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    expect(result.effectiveBetsValueWeighted).toBeGreaterThan(1);
    expect(result.usdExposurePctNav).toBe(60);
    expect(result.usdFxUp5PctNavImpact).toBe(3);
    expect(result.usdFxDown5PctNavImpact).toBe(-3);
    expect(result.correlations.find(x=>x.tickerA==="AAA"&&x.tickerB==="BBB")?.correlation).toBeGreaterThan(0.7);
    expect(result.clusters.find(x=>x.tickers.includes("AAA"))?.tickers).toContain("BBB");
    expect(result.clusters.find(x=>x.tickers.includes("AAA"))?.overStopExposureCap).toBe(true);
    expect(result.positions.find(x=>x.ticker==="AAA")?.beta).not.toBeNull();
    expect(result.positions.find(x=>x.ticker==="AAA")?.highRiskContribution).toBe(true);
    expect(result.marketDown10PctStressNavImpact).not.toBeNull();
    expect(result.marketDown10PctStressNavImpact).toBeLessThan(0);
  });

  it("uses complete USD NAV exposure including cash for static FX stress",()=>{
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,usdExposureMyr:700,
      fxAvailable:true,positions:fixture(),benchmarks,
    });
    expect(result.usdExposurePctNav).toBe(70);
    expect(result.usdFxUp5PctNavImpact).toBe(3.5);
    expect(result.usdFxDown5PctNavImpact).toBe(-3.5);
  });

  it("withholds FX risk when USD cash exists but historical FX is unavailable",()=>{
    const myrOnly:RiskV2PositionInput[]=[{
      ticker:"MYR1",currency:"MYR",marketValueMyr:500,
      returnsMyr:series(i=>Math.sin(i*0.4)*0.2),nativeReturns:series(i=>Math.sin(i*0.4)*0.2),
      stopExposureMyr:null,
    }];
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:500,usdExposureMyr:200,
      fxAvailable:false,positions:myrOnly,
    });
    expect(result.status).toBe("incomplete_fx");
    expect(result.portfolioVolatilityDailyPct).toBeNull();
  });

  it("withholds combined metrics when USD/MYR history is unavailable",()=>{
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,fxAvailable:false,positions:fixture(),
    });
    expect(result.status).toBe("incomplete_fx");
    expect(result.portfolioVolatilityAnnualizedPct).toBeNull();
  });

  it("withholds beta-based market stress when currency benchmarks are unavailable",()=>{
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,positions:fixture(),benchmarks:[],
    });
    expect(result.marketDown10PctStressNavImpact).toBeNull();
    expect(result.portfolioBetaByCurrency.every(item=>item.beta===null)).toBe(true);
  });

  it("withholds portfolio metrics when NAV or a position valuation is incomplete",()=>{
    const rows=fixture();
    rows[1]={...rows[1],marketValueMyr:null};
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:null,investedValueMyr:null,fxAvailable:true,positions:rows,
    });
    expect(result.status).toBe("incomplete_valuation");
  });

  it("requires at least 40 observations and does not infer missing history as zero",()=>{
    const rows=fixture().map(p=>({...p,returnsMyr:p.returnsMyr.slice(0,39)}));
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,positions:rows,
    });
    expect(result.status).toBe("insufficient_history");
    expect(result.incompleteTickers).toContain("AAA");
    expect(result.portfolioVolatilityDailyPct).toBeNull();
  });

  it("does not use returns dated after the requested as-of date",()=>{
    const rows=fixture();
    const baseline=calculatePortfolioRiskV2({
      asOfDate:"2026-02-20",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,positions:rows,benchmarks,
    });
    const withFuture=rows.map(p=>({...p,returnsMyr:[...p.returnsMyr,{date:"2026-12-30",returnPct:99}]}));
    const later=calculatePortfolioRiskV2({
      asOfDate:"2026-02-20",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,positions:withFuture,benchmarks,
    });
    expect(later).toEqual(baseline);
  });

  it("does not assign a correlation cluster when pairwise overlap is below 80 percent",()=>{
    const a=series(i=>Math.sin(i*0.7)*0.8+0.15,60,"2026-01-01");
    const b=series(i=>Math.sin(i*0.7)*0.8+0.15,60,"2026-01-16");
    const c=series(i=>Math.cos(i*0.43)*0.6-0.1,40,"2026-01-21");
    const rows:RiskV2PositionInput[]=[
      {ticker:"AAA",currency:"USD",marketValueMyr:300,returnsMyr:a,nativeReturns:a,stopExposureMyr:20},
      {ticker:"BBB",currency:"USD",marketValueMyr:300,returnsMyr:b,nativeReturns:b,stopExposureMyr:10},
      {ticker:"CCC",currency:"MYR",marketValueMyr:200,returnsMyr:c,nativeReturns:c,stopExposureMyr:5},
    ];
    const result=calculatePortfolioRiskV2({
      asOfDate:"2026-12-31",totalNavMyr:1000,investedValueMyr:800,fxAvailable:true,positions:rows,benchmarks,
    });
    expect(result.status).toBe("ready");
    const pair=result.correlations.find(x=>x.tickerA==="AAA"&&x.tickerB==="BBB");
    expect(pair?.correlation).toBeNull();
    expect(pair?.clustered).toBe(false);
  });
});

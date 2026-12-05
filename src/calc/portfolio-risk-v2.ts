export interface RiskV2ReturnPoint { date: string; returnPct: number }
export interface RiskV2PricePoint { date: string; close: number }
export interface RiskV2FxPoint { date: string; myrPerUsd: number }

/** Build dated returns. Supplying FX converts USD prices into MYR before returns are calculated. */
export function buildRiskV2Returns(prices:RiskV2PricePoint[],fxRates?:RiskV2FxPoint[]):RiskV2ReturnPoint[] {
  const fx=new Map((fxRates??[]).filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&valid(p.myrPerUsd)&&p.myrPerUsd>0)
    .map(p=>[p.date,p.myrPerUsd]));
  const values=(prices??[]).filter(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&valid(p.close)&&p.close>0)
    .sort((a,b)=>a.date.localeCompare(b.date))
    .flatMap(p=>{
      const rate=fxRates===undefined?1:fx.get(p.date);
      return rate===undefined?[]:[{date:p.date,value:p.close*rate}];
    });
  const result:RiskV2ReturnPoint[]=[];
  let previous:{date:string;value:number}|null=null;
  for(const current of values){
    if(previous){
      const days=(Date.parse(current.date+"T00:00:00Z")-Date.parse(previous.date+"T00:00:00Z"))/86400000;
      if(days>4){previous=current;continue;}
      if(current.value>0&&previous.value>0){
        result.push({date:current.date,returnPct:(current.value/previous.value-1)*100});
      }
    }
    previous=current;
  }
  return result;
}

export interface RiskV2PositionInput {
  ticker: string;
  currency: "USD" | "MYR";
  marketValueMyr: number | null;
  returnsMyr: RiskV2ReturnPoint[];
  nativeReturns: RiskV2ReturnPoint[];
  stopExposureMyr: number | null;
}
export interface RiskV2BenchmarkInput {
  currency: "USD" | "MYR";
  returns: RiskV2ReturnPoint[];
}
export interface PortfolioRiskV2Input {
  asOfDate: string;
  totalNavMyr: number | null;
  /** Sum of priced non-MMF positions included in the return matrix. */
  investedValueMyr: number | null;
  /** All USD-denominated NAV, including cash and MMFs, converted with validated current FX. */
  usdExposureMyr?: number | null;
  fxAvailable: boolean;
  positions: RiskV2PositionInput[];
  benchmarks?: RiskV2BenchmarkInput[];
  targetAnnualVolatilityPct?: number | null;
  clusterStopExposureCapPct?: number;
}
export interface RiskV2Correlation {
  tickerA: string; tickerB: string; correlation: number | null;
  overlapDays: number; clustered: boolean;
}
export interface RiskV2Cluster {
  id: string; tickers: string[]; exposurePctNav: number | null;
  stopExposurePctNav: number | null; overStopExposureCap: boolean;
}
export interface RiskV2PositionMetric {
  ticker: string; annualizedVolatilityPct: number | null; beta: number | null;
  betaObservations: number; weightPctNav: number | null;
  riskContributionPct: number | null; shareOfPortfolioRiskPct: number | null; highRiskContribution: boolean;
  clusterId: string | null; clusterStopExposurePctNav: number | null;
  clusterCapExceeded: boolean; volatilityScale: number | null;
}
export interface PortfolioRiskV2Result {
  policyVersion: "portfolio_risk_v2.0";
  asOfDate: string;
  status: "ready" | "incomplete_valuation" | "incomplete_fx" | "insufficient_history";
  methodology: "historical_daily_returns_myr";
  isForecast: false;
  observations: number;
  incompleteTickers: string[];
  portfolioVolatilityDailyPct: number | null;
  portfolioVolatilityAnnualizedPct: number | null;
  historicalVaR95OneDayPct: number | null;
  historicalES95OneDayPct: number | null;
  historicalVaR95TenDayPct: number | null;
  historicalES95TenDayPct: number | null;
  maxDrawdownPct: number | null;
  currentDrawdownPct: number | null;
  effectiveBetsValueWeighted: number | null;
  effectiveBetsRiskWeighted: number | null;
  usdExposurePctNav: number | null;
  usdFxUp5PctNavImpact: number | null;
  usdFxDown5PctNavImpact: number | null;
  marketDown10PctStressNavImpact: number | null;
  marketDown10PctStressByCurrency: Array<{currency:"USD"|"MYR";beta:number|null;impactPctNav:number|null}>;
  correlations: RiskV2Correlation[];
  clusters: RiskV2Cluster[];
  positions: RiskV2PositionMetric[];
  portfolioBetaByCurrency: Array<{currency:"USD"|"MYR";beta:number|null;observations:number}>;
  notes: string[];
}

const MIN_HISTORY = 40;
const WINDOW = 60;
const OVERLAP_FRACTION = 0.8;
const DEFAULT_CLUSTER_STOP_CAP_PCT = 2.5;
const ANNUAL_SESSIONS = 252;
const round = (value:number, digits=6) => Number(value.toFixed(digits));
const valid = (value:unknown): value is number => typeof value==="number" && Number.isFinite(value);

function cleanReturns(points:RiskV2ReturnPoint[],asOfDate:string):RiskV2ReturnPoint[] {
  const map=new Map<string,number>();
  for(const point of points??[]){
    if(/^\d{4}-\d{2}-\d{2}$/.test(point.date)&&point.date<=asOfDate&&valid(point.returnPct)&&point.returnPct>-100&&point.returnPct<1000){
      map.set(point.date,point.returnPct);
    }
  }
  return [...map].sort((a,b)=>a[0].localeCompare(b[0])).slice(-WINDOW).map(([date,returnPct])=>({date,returnPct}));
}
function aligned(a:RiskV2ReturnPoint[],b:RiskV2ReturnPoint[]):Array<[number,number]> {
  const right=new Map(b.map(p=>[p.date,p.returnPct]));
  return a.flatMap(p=>right.has(p.date)?[[p.returnPct,right.get(p.date)!] as [number,number]]:[]);
}
function mean(values:number[]):number { return values.reduce((s,v)=>s+v,0)/values.length; }
function variance(values:number[]):number {
  if(values.length<2)return 0;
  const m=mean(values);
  return values.reduce((s,v)=>s+(v-m)**2,0)/(values.length-1);
}
function covariance(a:number[],b:number[]):number {
  if(a.length!==b.length||a.length<2)return 0;
  const ma=mean(a),mb=mean(b);
  return a.reduce((s,v,i)=>s+(v-ma)*(b[i]-mb),0)/(a.length-1);
}
function correlation(pairs:Array<[number,number]>):number|null {
  if(pairs.length<MIN_HISTORY)return null;
  const a=pairs.map(p=>p[0]),b=pairs.map(p=>p[1]);
  const va=variance(a),vb=variance(b);
  if(va<=0||vb<=0)return null;
  return Math.max(-1,Math.min(1,covariance(a,b)/Math.sqrt(va*vb)));
}
function quantile(values:number[],p:number):number|null {
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  const index=(sorted.length-1)*p,lo=Math.floor(index),hi=Math.ceil(index);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(index-lo);
}
function maxDrawdown(returns:number[]):{max:number;current:number} {
  let wealth=1,peak=1,max=0;
  for(const r of returns){
    wealth*=1+r/100;
    peak=Math.max(peak,wealth);
    max=Math.min(max,wealth/peak-1);
  }
  return {max:Math.abs(max)*100,current:(wealth/peak-1)*100};
}
function empty(input:PortfolioRiskV2Input,status:PortfolioRiskV2Result["status"],incompleteTickers:string[],notes:string[]):PortfolioRiskV2Result {
  return {policyVersion:"portfolio_risk_v2.0",asOfDate:input.asOfDate,status,methodology:"historical_daily_returns_myr",isForecast:false,
    observations:0,incompleteTickers,portfolioVolatilityDailyPct:null,portfolioVolatilityAnnualizedPct:null,
    historicalVaR95OneDayPct:null,historicalES95OneDayPct:null,historicalVaR95TenDayPct:null,historicalES95TenDayPct:null,
    maxDrawdownPct:null,currentDrawdownPct:null,effectiveBetsValueWeighted:null,effectiveBetsRiskWeighted:null,
    usdExposurePctNav:null,usdFxUp5PctNavImpact:null,usdFxDown5PctNavImpact:null,marketDown10PctStressNavImpact:null,marketDown10PctStressByCurrency:[],correlations:[],clusters:[],positions:[],
    portfolioBetaByCurrency:[],notes};
}
function betaFor(a:RiskV2ReturnPoint[],b:RiskV2ReturnPoint[]):{beta:number|null;observations:number} {
  const pairs=aligned(a,b);
  if(pairs.length<MIN_HISTORY)return {beta:null,observations:pairs.length};
  const x=pairs.map(p=>p[1]),y=pairs.map(p=>p[0]),vx=variance(x);
  return {beta:vx>0?round(covariance(y,x)/vx):null,observations:pairs.length};
}

/** Deterministic historical risk calculation. All portfolio returns must already be expressed in MYR. */
export function calculatePortfolioRiskV2(input:PortfolioRiskV2Input):PortfolioRiskV2Result {
  const positions=input.positions.filter(p=>p.marketValueMyr!==0);
  const incomplete=positions.filter(p=>!valid(p.marketValueMyr)||p.marketValueMyr!<0||cleanReturns(p.returnsMyr,input.asOfDate).length<MIN_HISTORY).map(p=>p.ticker);
  if((positions.some(p=>p.currency==="USD")||(valid(input.usdExposureMyr)&&input.usdExposureMyr>0))&&!input.fxAvailable){
    return empty(input,"incomplete_fx",positions.filter(p=>p.currency==="USD").map(p=>p.ticker),["Historical USD/MYR conversion is unavailable; combined MYR return risk is withheld."]);
  }
  const nav=input.totalNavMyr;
  if(!valid(nav)||nav<=0||!valid(input.investedValueMyr)||input.investedValueMyr!<0||
     positions.some(p=>!valid(p.marketValueMyr))||Math.abs(positions.reduce((s,p)=>s+(p.marketValueMyr??0),0)-input.investedValueMyr!)>Math.max(0.02,input.investedValueMyr!*0.001)){
    return empty(input,"incomplete_valuation",incomplete,["Combined MYR NAV or one or more position valuations are incomplete."]);
  }
  if(incomplete.length){
    return empty(input,"insufficient_history",incomplete,["At least 40 aligned daily MYR return observations are required for every held position."]);
  }
  if(!positions.length)return empty(input,"insufficient_history",[],["No invested positions are available for return-risk analysis."]);

  const returnsByTicker=new Map(positions.map(p=>[p.ticker,cleanReturns(p.returnsMyr,input.asOfDate)]));
  const correlations:RiskV2Correlation[]=[];
  const graph=new Map(positions.map(p=>[p.ticker,new Set<string>()]));
  for(let i=0;i<positions.length;i++)for(let j=i;j<positions.length;j++){
    const a=positions[i],b=positions[j],pairs=aligned(returnsByTicker.get(a.ticker)!,returnsByTicker.get(b.ticker)!);
    const minWindow=Math.min(returnsByTicker.get(a.ticker)!.length,returnsByTicker.get(b.ticker)!.length);
    const enough=pairs.length>=MIN_HISTORY&&pairs.length>=Math.ceil(minWindow*OVERLAP_FRACTION);
    const corr=i===j?1:enough?correlation(pairs):null;
    const clustered=i!==j&&corr!==null&&corr>=0.7;
    if(clustered){graph.get(a.ticker)!.add(b.ticker);graph.get(b.ticker)!.add(a.ticker);}
    correlations.push({tickerA:a.ticker,tickerB:b.ticker,correlation:corr===null?null:round(corr),overlapDays:pairs.length,clustered});
  }
  const clusters:RiskV2Cluster[]=[];
  const assigned=new Set<string>();
  for(const position of positions){
    if(assigned.has(position.ticker))continue;
    const stack=[position.ticker],members:string[]=[];
    while(stack.length){
      const ticker=stack.pop()!;
      if(assigned.has(ticker))continue;
      assigned.add(ticker);members.push(ticker);
      for(const next of graph.get(ticker)??[])if(!assigned.has(next))stack.push(next);
    }
    members.sort();
    const rows=positions.filter(p=>members.includes(p.ticker));
    const value=rows.reduce((s,p)=>s+(p.marketValueMyr??0),0);
    const stop=rows.every(p=>valid(p.stopExposureMyr)&&p.stopExposureMyr!>=0)
      ?rows.reduce((s,p)=>s+(p.stopExposureMyr??0),0):null;
    const stopPct=stop===null?null:stop/nav*100;
    clusters.push({id:"cluster:"+members.join("+"),tickers:members,exposurePctNav:round(value/nav*100),
      stopExposurePctNav:stopPct===null?null:round(stopPct),overStopExposureCap:stopPct!==null&&stopPct>(input.clusterStopExposureCapPct??DEFAULT_CLUSTER_STOP_CAP_PCT)});
  }
  const commonDates=positions.map(p=>new Set(returnsByTicker.get(p.ticker)!.map(x=>x.date)))
    .reduce((a,b)=>new Set([...a].filter(x=>b.has(x))));
  const shortest=Math.min(...positions.map(p=>returnsByTicker.get(p.ticker)!.length));
  const dates=[...commonDates].sort().slice(-WINDOW);
  if(dates.length<MIN_HISTORY||dates.length<Math.ceil(shortest*OVERLAP_FRACTION)){
    return {...empty(input,"insufficient_history",[],["Fewer than 40 common dates across all holdings; portfolio-wide covariance and tail metrics are withheld."]),correlations,clusters};
  }
  const byTicker=new Map(positions.map(p=>[p.ticker,new Map(returnsByTicker.get(p.ticker)!.map(x=>[x.date,x.returnPct]))]));
  const weights=positions.map(p=>(p.marketValueMyr??0)/nav);
  const portfolioReturns=dates.map(date=>positions.reduce((sum,p,i)=>sum+weights[i]*byTicker.get(p.ticker)!.get(date)!,0));
  const dailyVol=Math.sqrt(variance(portfolioReturns));
  const annualVol=dailyVol*Math.sqrt(ANNUAL_SESSIONS);
  const q=quantile(portfolioReturns,0.05);
  const tail=q===null?[]:portfolioReturns.filter(r=>r<=q);
  const es=tail.length?mean(tail):null;
  const dd=maxDrawdown(portfolioReturns);
  const matrix=positions.map(a=>positions.map(b=>{
    const left=byTicker.get(a.ticker)!,right=byTicker.get(b.ticker)!;
    const x=dates.map(date=>left.get(date)!);
    const y=dates.map(date=>right.get(date)!);
    return covariance(x,y);
  }));
  const sigma2=weights.reduce((sum,wi,i)=>sum+weights.reduce((inner,wj,j)=>inner+wi*matrix[i][j]*wj,0),0);
  const sigma=Math.sqrt(Math.max(0,sigma2));
  const riskContributions=positions.map((p,i)=>{
    const marginal=matrix[i].reduce((sum,cov,j)=>sum+cov*weights[j],0);
    const contribution=sigma>0?weights[i]*marginal/sigma:0;
    return {ticker:p.ticker,contribution,share:sigma>0?contribution/sigma*100:null};
  });
  const positiveShares=riskContributions.map(x=>x.share).filter((x):x is number=>x!==null&&x>=0);
  const shareSum=positiveShares.reduce((s,v)=>s+v,0);
  const effectiveRisk=positiveShares.length===positions.length&&shareSum>0
    ?1/positiveShares.reduce((s,v)=>s+(v/shareSum)**2,0):null;
  const investedWeightSum=weights.reduce((s,v)=>s+v,0);
  const effectiveValue=investedWeightSum>0?1/weights.reduce((s,v)=>s+(v/investedWeightSum)**2,0):null;
  const usdValue=valid(input.usdExposureMyr)?input.usdExposureMyr:positions.filter(p=>p.currency==="USD").reduce((s,p)=>s+(p.marketValueMyr??0),0);
  const usdExposurePct=usdValue/nav*100;
  const betaByPosition=positions.map(p=>{
    const benchmark=input.benchmarks?.find(b=>b.currency===p.currency);
    const native=cleanReturns(p.nativeReturns,input.asOfDate);
    const beta=benchmark?betaFor(native,cleanReturns(benchmark.returns,input.asOfDate)):{beta:null,observations:0};
    const cluster=clusters.find(c=>c.tickers.includes(p.ticker))!;
    const target=input.targetAnnualVolatilityPct;
    const vol=Math.sqrt(variance(returnsByTicker.get(p.ticker)!.map(x=>x.returnPct)))*Math.sqrt(ANNUAL_SESSIONS);
    return {ticker:p.ticker,annualizedVolatilityPct:round(vol),beta:beta.beta,betaObservations:beta.observations,
      weightPctNav:round(weights[positions.indexOf(p)]*100),
      riskContributionPct:riskContributions[positions.indexOf(p)].contribution===0?0:round(riskContributions[positions.indexOf(p)].contribution),
      shareOfPortfolioRiskPct:riskContributions[positions.indexOf(p)].share===null?null:round(riskContributions[positions.indexOf(p)].share!),
      highRiskContribution:riskContributions[positions.indexOf(p)].share!==null&&riskContributions[positions.indexOf(p)].share!>35,
      clusterId:cluster.id,clusterStopExposurePctNav:cluster.stopExposurePctNav,clusterCapExceeded:cluster.overStopExposureCap,
      volatilityScale:valid(target)&&target!>0&&vol>0?round(Math.min(1,target!/vol)):null};
  });
  const portfolioBetaByCurrency=(["USD","MYR"] as const).filter(currency=>positions.some(p=>p.currency===currency)).map(currency=>{
    const rows=betaByPosition.filter(p=>positions.find(x=>x.ticker===p.ticker)?.currency===currency);
    return {currency,beta:rows.length&&rows.every(p=>p.beta!==null)
      ?round(rows.reduce((s,p)=>s+(p.beta??0)*(positions.find(x=>x.ticker===p.ticker)!.marketValueMyr??0),0)/
        rows.reduce((s,p)=>s+(positions.find(x=>x.ticker===p.ticker)!.marketValueMyr??0),0)):null,
      observations:rows.length?Math.min(...rows.map(p=>p.betaObservations)):0};
  });
  const marketDown10PctStressByCurrency=portfolioBetaByCurrency.map(item=>{
    const currencyValue=positions.filter(p=>p.currency===item.currency).reduce((sum,p)=>sum+(p.marketValueMyr??0),0);
    return {currency:item.currency,beta:item.beta,
      impactPctNav:item.beta===null?null:round(currencyValue/nav*item.beta*(-10))};
  });
  const marketDown10PctStressNavImpact=marketDown10PctStressByCurrency.every(item=>item.impactPctNav!==null)
    ?round(marketDown10PctStressByCurrency.reduce((sum,item)=>sum+(item.impactPctNav??0),0)):null;
  const notes=[
    "Historical MYR-denominated daily returns for quoted non-MMF positions; not a forecast.",
    "Cash and money-market funds are excluded from the return matrix and treated as zero-return NAV weight; USD exposure stress includes USD holdings, MMFs and cash when fully valued.",
    "Annualized volatility uses 252 sessions. Ten-day VaR/ES use square-root-of-time scaling and are approximations.",
    "Correlation clusters use pairwise correlation >= 0.70; unavailable pairs are not assumed uncorrelated.",
    "FX exposure stress is a static +/-5% USD/MYR shock applied to current USD NAV weight; it is not a forecast.",
    "Market stress assumes both currency-matched benchmarks fall 10% simultaneously and applies historical sleeve betas; it is a deterministic scenario, not a forecast."
  ];
  return {policyVersion:"portfolio_risk_v2.0",asOfDate:input.asOfDate,status:"ready",methodology:"historical_daily_returns_myr",isForecast:false,
    observations:dates.length,incompleteTickers:[],portfolioVolatilityDailyPct:round(dailyVol),portfolioVolatilityAnnualizedPct:round(annualVol),
    historicalVaR95OneDayPct:q===null?null:round(Math.max(0,-q)),historicalES95OneDayPct:es===null?null:round(Math.max(0,-es)),
    historicalVaR95TenDayPct:q===null?null:round(Math.max(0,-q)*Math.sqrt(10)),historicalES95TenDayPct:es===null?null:round(Math.max(0,-es)*Math.sqrt(10)),
    maxDrawdownPct:round(dd.max),currentDrawdownPct:round(dd.current),effectiveBetsValueWeighted:effectiveValue===null?null:round(effectiveValue),
    effectiveBetsRiskWeighted:effectiveRisk===null?null:round(effectiveRisk),usdExposurePctNav:round(usdExposurePct),
    usdFxUp5PctNavImpact:round(usdExposurePct*0.05),usdFxDown5PctNavImpact:round(-usdExposurePct*0.05),
    marketDown10PctStressNavImpact,marketDown10PctStressByCurrency,
    correlations,clusters,positions:betaByPosition,portfolioBetaByCurrency,notes};
}

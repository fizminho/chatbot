import type { Candle } from "./indicators";
export interface HistoricalSimulationInput {ticker:string;market:"US"|"MY";currency:"USD"|"MYR";entryDate:string;exitDate:string;quantity:number;candles:Array<Candle & {date:string}>;}
export interface HistoricalSimulationResult {ticker:string;market:"US"|"MY";currency:"USD"|"MYR";entryDate:string;exitDate:string;tradingSessions:number;entryPrice:number;exitPrice:number;quantity:number;investedValue:number;endingValue:number;profitLoss:number;returnPct:number;highestPrice:number;lowestPrice:number;maxFavourableExcursionPct:number;maxAdverseExcursionPct:number;maxPeakToTroughDrawdownPct:number;peakDate:string;troughDate:string;}
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0;
/** Price-only buy-and-hold replay. Entry and exit must be exact trading-session closes. */
export function calculateHistoricalSimulation(input:HistoricalSimulationInput):HistoricalSimulationResult|null{
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(input.ticker)||!["US","MY"].includes(input.market)||!["USD","MYR"].includes(input.currency)||
  !validDate(input.entryDate)||!validDate(input.exitDate)||input.exitDate<=input.entryDate||!Number.isFinite(input.quantity)||input.quantity<=0)return null;
 const byDate=new Map<string,Candle>();
 for(const c of input.candles){if(!validDate(c.date)||!positive(c.close)||!positive(c.high)||!positive(c.low)||c.high<c.low||c.close<c.low||c.close>c.high)continue;byDate.set(c.date,c);}
 const entry=byDate.get(input.entryDate),exit=byDate.get(input.exitDate);if(!entry||!exit)return null;
 const window=[...byDate.values()].filter(c=>c.date!>=input.entryDate&&c.date!<=input.exitDate).sort((a,b)=>a.date!.localeCompare(b.date!));
 if(window.length<2||window[0].date!==input.entryDate||window[window.length-1].date!==input.exitDate)return null;
 // The hypothetical purchase occurs at the entry close. Entry-day High/Low happened
 // before that fill and must not affect post-entry excursions or drawdown.
 let peak=entry.close,peakDate=input.entryDate,maxDrawdown=0,troughDate=input.entryDate,highest=entry.close,lowest=entry.close;
 for(const c of window.slice(1)){
  if(c.low<lowest)lowest=c.low;if(c.high>highest)highest=c.high;
  // Daily OHLC cannot reveal whether today's high or low came first. Compare today's
  // low with the prior-session peak, then update the peak using today's high.
  const drawdown=(c.low/peak-1)*100;if(drawdown<maxDrawdown){maxDrawdown=drawdown;troughDate=c.date!;}
  if(c.high>peak){peak=c.high;peakDate=c.date!;}
 }
 const investedValue=entry.close*input.quantity,endingValue=exit.close*input.quantity,profitLoss=endingValue-investedValue;
 return {ticker:input.ticker,market:input.market,currency:input.currency,entryDate:input.entryDate,exitDate:input.exitDate,tradingSessions:window.length-1,
  entryPrice:entry.close,exitPrice:exit.close,quantity:input.quantity,investedValue,endingValue,profitLoss,returnPct:(exit.close/entry.close-1)*100,
  highestPrice:highest,lowestPrice:lowest,maxFavourableExcursionPct:(highest/entry.close-1)*100,maxAdverseExcursionPct:(lowest/entry.close-1)*100,
  maxPeakToTroughDrawdownPct:maxDrawdown,peakDate,troughDate};
}

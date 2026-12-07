import type {Currency,VolClass} from "../commands";
import type {BracketResult} from "./brackets";

export const MIN_STRUCTURAL_ENTRY_REWARD_RISK = 2;

export interface OpportunityInput {
 currency:Currency;
 entry:number;
 quantity:number|null;
 spend:number|null;
 fee:number;
 lotSize?:number|null;
 cash:number;
 cashComplete?:boolean;
 existingQuantity:number;
 existingAverageCost:number;
 existingMarketValue:number|null;
 portfolioValueMyr:number|null;
 usdMyrRate:number|null;
 bracket:BracketResult;
 freshnessStatus:"fresh"|"stale"|"unknown";
}
export interface OpportunityResult {
 estimatedQuantity:number|null;
 estimatedSpend:number|null;
 lotSize:number|null;
 lotSizeValid:boolean|null;
 cashAfter:number|null;
 cashSufficient:boolean|null;
 projectedQuantity:number|null;
 projectedAverageCost:number|null;
 projectedMarketValue:number|null;
 projectedWeightPct:number|null;
 potentialLoss:number|null;
 potentialGainTp1:number|null;
 potentialGainTp2:number|null;
 setupStatus:"potential_setup"|"wait_for_better_entry"|"insufficient_data";
 portfolioFit:"fits"|"insufficient_cash"|"concentration_review"|"insufficient_data";
 verdict:"potential_setup"|"wait_for_better_entry"|"hold_manage_existing"|"avoid_adding_risk"|"insufficient_data";
 reasons:string[];
}
const valid=(v:number|null):v is number=>v!==null&&Number.isFinite(v);
export function analyseOpportunity(input:OpportunityInput):OpportunityResult{
 const reasons:string[]=[];
 const rawQuantity=input.quantity!==null?input.quantity:
  input.spend!==null&&input.spend>input.fee?(input.spend-input.fee)/input.entry:null;
 const lotSize=input.lotSize!==undefined&&input.lotSize!==null&&Number.isFinite(input.lotSize)&&input.lotSize>0?input.lotSize:null;
 const q=rawQuantity===null?null:input.quantity===null&&lotSize!==null?Math.floor((rawQuantity+1e-10)/lotSize)*lotSize:rawQuantity;
 const lotSizeValid=q===null||lotSize===null?null:q>0&&Math.abs(q/lotSize-Math.round(q/lotSize))<1e-8;
 const spend=q===null?null:q*input.entry+input.fee;
 const cashAfter=spend===null||input.cashComplete===false?null:input.cash-spend;
 const cashSufficient=cashAfter===null?null:cashAfter>=-1e-8;
 const bracket=input.bracket;
 const minimumRewardRisk=bracket.levelSource==="structural"?MIN_STRUCTURAL_ENTRY_REWARD_RISK:1;
 const setupStatus=input.freshnessStatus!=="fresh"||bracket.stopLoss===null||bracket.takeProfit1===null||bracket.takeProfit2===null
  ?"insufficient_data":bracket.analysisMode!=="standard"||bracket.status==="weak_reward_risk"||bracket.riskReward1===null||bracket.riskReward1<minimumRewardRisk
  ?"wait_for_better_entry":"potential_setup";
 if(setupStatus==="insufficient_data")reasons.push(input.freshnessStatus!=="fresh"?"Market data is stale or freshness cannot be confirmed; a confident setup assessment is withheld.":"Technical history is insufficient to calculate a complete stop and target plan.");
 if(setupStatus==="wait_for_better_entry"&&bracket.analysisMode!=="standard")reasons.push("The chart has only "+bracket.barsAvailable+" daily bars ("+bracket.confidence+" confidence). Provisional IPO/limited-history levels are for monitoring; wait for more sessions before treating this as a buy setup.");
 else if(setupStatus==="wait_for_better_entry")reasons.push("TP1 offers less than "+minimumRewardRisk+"R of reward relative to the proposed stop.");
 if(bracket.status==="ready")reasons.push("The reference bracket has at least "+minimumRewardRisk+"R to TP1; this is not a prediction or a buy signal.");
 if(cashSufficient===false)reasons.push("The proposed purchase exceeds combined USD and MYR wallet buying power after indicative FX conversion.");
 if(input.cashComplete===false)reasons.push("Combined buying power cannot be confirmed because a fresh USD/MYR exchange rate is unavailable; only the native-currency wallet is known.");
 if(lotSize!==null&&lotSizeValid===false)reasons.push("The entered quantity is not a multiple of the configured lot size ("+lotSize+"). Adjust the quantity before treating this as a valid scenario.");
 if(lotSize===null)reasons.push("Instrument lot size is not configured; quantity is an estimate and trading-unit validity is unknown.");
 if(input.quantity===null&&input.spend!==null&&lotSize!==null&&q!==null&&q*input.entry+input.fee<input.spend-1e-8)reasons.push("Quantity was rounded down to the configured lot size; unused budget remains in cash.");
 const projectedQuantity=q===null?null:input.existingQuantity+q;
 const projectedAverageCost=projectedQuantity!==null&&projectedQuantity>0&&q!==null
  ?(input.existingQuantity*input.existingAverageCost+q*input.entry+input.fee)/projectedQuantity:null;
 const projectedMarketValue=input.existingMarketValue===null||q===null?null:input.existingMarketValue+q*input.entry;
 const projectedValueMyr=projectedMarketValue===null?null:input.currency==="USD"&&input.usdMyrRate!==null?projectedMarketValue*input.usdMyrRate:input.currency==="MYR"?projectedMarketValue:null;
 const feeMyr=input.currency==="USD"&&input.usdMyrRate!==null?input.fee*input.usdMyrRate:input.currency==="MYR"?input.fee:null;
 const projectedWeightPct=projectedValueMyr!==null&&input.portfolioValueMyr!==null&&feeMyr!==null&&
  input.portfolioValueMyr>feeMyr&&spend!==null
  ?(projectedValueMyr/(input.portfolioValueMyr-feeMyr))*100:null;
 const potentialLoss=q!==null&&bracket.stopLoss!==null?Math.max(0,(input.entry-bracket.stopLoss)*q+input.fee):null;
 const potentialGainTp1=q!==null&&bracket.takeProfit1!==null?(bracket.takeProfit1-input.entry)*q-input.fee:null;
 const potentialGainTp2=q!==null&&bracket.takeProfit2!==null?(bracket.takeProfit2-input.entry)*q-input.fee:null;
 let portfolioFit:OpportunityResult["portfolioFit"]="insufficient_data";
 if(cashSufficient===false)portfolioFit="insufficient_cash";
 else if(cashSufficient===true&&projectedWeightPct!==null)portfolioFit=projectedWeightPct>25?"concentration_review":"fits";
 if(portfolioFit==="concentration_review")reasons.push("The simulated position would exceed the 25% review threshold of the combined USD and MYR portfolio (converted to MYR).");
 if(portfolioFit==="insufficient_data")reasons.push("Portfolio fit cannot be fully assessed because quantity, cash or portfolio valuation data is incomplete.");
 let verdict:OpportunityResult["verdict"]="insufficient_data";
 if(lotSizeValid===false)verdict="insufficient_data";
 else if(cashSufficient===false||portfolioFit==="concentration_review")verdict="avoid_adding_risk";
 else if(setupStatus==="wait_for_better_entry")verdict="wait_for_better_entry";
 else if(setupStatus==="potential_setup"&&portfolioFit==="fits")verdict="potential_setup";
 return {estimatedQuantity:q,estimatedSpend:spend,lotSize,lotSizeValid,cashAfter,cashSufficient,projectedQuantity,projectedAverageCost,projectedMarketValue,projectedWeightPct,potentialLoss,potentialGainTp1,potentialGainTp2,setupStatus,portfolioFit,verdict,reasons};
}

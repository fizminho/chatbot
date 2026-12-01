export type AccumulationVerdict = "add_more" | "hold" | "wait" | "reduce_risk" | "insufficient_data";
export interface AccumulationInput {
 freshness: "fresh" | "stale" | "unknown";
 assetType: "equity" | "etf" | "mmf";
 currentPrice: number | null;
 stopLoss: number | null;
 takeProfit1: number | null;
 rewardRisk1: number | null;
 signal: "Positive" | "Neutral" | "Negative" | null;
 rsi14: number | null;
 managementStatus: string;
 cashAfter: number | null;
 projectedWeightPct: number | null;
 projectedQuantity: number | null;
 projectedAverageCost: number | null;
 fee: number;
}
export interface AccumulationAdvice {
 verdict: AccumulationVerdict;
 title: string;
 reasons: string[];
 projectedStopRisk: number | null;
 stopDistancePct: number | null;
}
export function adviseAccumulation(input: AccumulationInput): AccumulationAdvice {
 const reasons: string[] = [];
 const currentPrice = input.currentPrice;
 const validPrice = currentPrice !== null && Number.isFinite(currentPrice) && currentPrice > 0;
 if (input.assetType === "mmf") return { verdict:"insufficient_data", title:"Not applicable to a money-market fund", reasons:["MMFs are cash equivalents and do not use equity accumulation or stop-loss analysis."], projectedStopRisk:null, stopDistancePct:null };
 if (input.freshness !== "fresh" || !validPrice || currentPrice === null || input.projectedQuantity === null || input.projectedAverageCost === null || input.cashAfter === null || input.projectedWeightPct === null) {
  return { verdict:"insufficient_data", title:"Insufficient current data", reasons:["A fresh daily close and a valid hypothetical purchase size are required before assessing whether to add."], projectedStopRisk:null, stopDistancePct:null };
 }
 if (input.managementStatus === "limited_history" || input.managementStatus === "ipo_early_stage") {
  return { verdict:"wait", title:"Wait for more trading history", reasons:["The position is being managed with provisional short-lookback levels. Do not add exposure until the chart develops a more reliable history."], projectedStopRisk:input.stopLoss!==null?Math.max(0,(currentPrice-input.stopLoss)*input.projectedQuantity):null, stopDistancePct:input.stopLoss===null?null:(currentPrice-input.stopLoss)/currentPrice*100 };
 }
 if (input.managementStatus === "stop_breached" || (input.stopLoss !== null && currentPrice <= input.stopLoss)) {
  return { verdict:"reduce_risk", title:"Do not average down into a breached stop", reasons:["The latest daily close is at or below the existing reference stop. Review the original risk plan before considering more capital.","Adding shares does not repair a broken price setup and must not move the existing stop lower."], projectedStopRisk:0, stopDistancePct:input.stopLoss === null ? null : (currentPrice-input.stopLoss)/currentPrice*100 };
 }
 if (input.cashAfter !== null && input.cashAfter < -1e-8) reasons.push("The hypothetical purchase exceeds available cash in this currency.");
 if (input.projectedWeightPct !== null && input.projectedWeightPct > 25) reasons.push("The projected position exceeds the 25% single-position review threshold.");
 if (input.freshness !== "fresh") reasons.push("Market data is not fresh.");
 if (input.signal === "Negative") reasons.push("The technical rule-count signal is Negative.");
 if (input.rsi14 !== null && input.rsi14 >= 70) reasons.push("RSI(14) is overbought; wait for a better entry rather than chasing strength.");
 if (input.managementStatus === "stop_watch") reasons.push("The current close is too close to the existing stop reference.");
 if (input.rewardRisk1 === null || input.rewardRisk1 < 1) reasons.push("The remaining upside to TP1 is less than 1R from the current close.");
 if (input.stopLoss === null || input.takeProfit1 === null) reasons.push("A complete stop and TP1 plan is unavailable.");
 const stopDistancePct = input.stopLoss === null ? null : (currentPrice-input.stopLoss)/currentPrice*100;
 const projectedStopRisk = input.stopLoss !== null && input.stopLoss < currentPrice
  ? Math.max(0,(currentPrice-input.stopLoss)*input.projectedQuantity+Math.max(0,input.fee)) : null;
 if (input.cashAfter !== null && input.cashAfter < -1e-8 || (input.projectedWeightPct !== null && input.projectedWeightPct > 25)) {
  return { verdict:"hold", title:"Keep the current position size", reasons, projectedStopRisk, stopDistancePct };
 }
 if (input.signal === "Negative" || (input.rsi14 !== null && input.rsi14 >= 70) || input.managementStatus === "stop_watch" || input.rewardRisk1 === null || input.rewardRisk1 < 1 || input.stopLoss === null || input.takeProfit1 === null) {
  return { verdict:"wait", title:"Wait. Do not add yet", reasons, projectedStopRisk, stopDistancePct };
 }
 if (input.managementStatus === "tp1_reached" || input.managementStatus === "tp2_reached" || input.managementStatus === "protect_gains") {
  reasons.push("The existing position is already in a profit-management phase. Protect the current stop rather than increasing exposure automatically.");
  return { verdict:"hold", title:"Hold and protect existing gains", reasons, projectedStopRisk, stopDistancePct };
 }
 reasons.push("The daily-close setup is fresh, the existing stop is not breached, TP1 offers at least 1R, and the hypothetical size fits available cash and the concentration review threshold.");
 reasons.push("Keep the existing stop reference unchanged. This analysis does not recommend widening it to accommodate a larger position.");
 return { verdict:"add_more", title:"Adding may be reasonable to consider", reasons, projectedStopRisk, stopDistancePct };
}

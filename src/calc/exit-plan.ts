import type { InstrumentConfig } from "./instrument-config";
import { estimateMoomooMySellFees, type FeeEstimate } from "./fees";

export interface ExitPolicy {
  tp1Fraction: number;
  lotSize: number;
  tp1Filled?: boolean;
  /** Optional minimum partial quantity when a position can retain at least one unit. */
  minimumTp1Quantity?: number;
  /** Minimum USD notional required for a fractional TP1 sell order. */
  minimumTp1OrderValue?: number;
}
export type ExitDecisionStatus = "sell_tp1_partial" | "sell_tp2_remaining" | "sell_all_stop" | "hold" | "unavailable";
export interface ExitDecision { status: ExitDecisionStatus; quantity: number | null; triggerPrice: number | null; reason: string; }
export interface ExitProjectionLeg {
  quantity: number | null;
  sellPctOfCurrent: number | null;
  sellPctOfRemaining: number | null;
  grossProceeds: number | null;
  estimatedFees: FeeEstimate | null;
  netProceeds: number | null;
  grossPnl: number | null;
  netPnl: number | null;
}
export interface ExitProjection {
  tp1: ExitProjectionLeg;
  tp2: ExitProjectionLeg;
  stop: ExitProjectionLeg;
  tp2CumulativeGrossPnl: number | null;
  tp2CumulativeNetPnl: number | null;
  tp2CumulativeEstimatedFees: number | null;
  basis: "average_cost";
  note: string;
}
export interface ExitPlan {
  decision: ExitDecision;
  configured: boolean;
  policySource: "automatic" | "unavailable";
  quantity: number;
  lotSize: number | null;
  /** Configured TP1 target fraction. */
  tp1Fraction: number | null;
  /** Actual rounded TP1 fraction of the current recorded quantity. */
  tp1ActualFraction: number | null;
  tp1AlreadyFilled: boolean;
  tp1Quantity: number | null;
  tp1Remaining: number | null;
  tp2QuantityAfterTp1: number | null;
  slQuantity: number | null;
  tp1EstimatedProceeds: number | null;
  tp2EstimatedProceedsAfterTp1: number | null;
  slEstimatedProceeds: number | null;
  projection?: ExitProjection | null;
  notes: string[];
}
const valid=(v:number)=>Number.isFinite(v)&&v>0;
/**
 * Derive a per-position TP1 allocation from the current technical evidence.
 * Higher uncertainty increases the amount realised at TP1; stronger, mature
 * setups retain more shares for TP2. This is deterministic and has no user
 * configurable percentage.
 */
export function calculateAutomaticExitPolicy(input:{
  ticker:string;
  assetType:"equity"|"etf"|"mmf";
  currency:"USD"|"MYR";
  quantity:number;
  volatilityClass:"low"|"normal"|"high";
  confidence:"standard"|"moderate"|"low"|"very_low";
  maturityStage:"ipo_discovery"|"early_technical"|"developing"|"mature";
  riskReward1:number|null;
  riskReward2:number|null;
  tp1Filled?:boolean;
  instrumentConfig?: Pick<InstrumentConfig, "sellable" | "lotSize" | "fractional" | "minOrderValue"> | null;
}):ExitPolicy|null {
  if(input.assetType==="mmf"||!Number.isFinite(input.quantity)||input.quantity<=0)return null;
  if(!input.ticker.trim())return null;
  if(!["low","normal","high"].includes(input.volatilityClass)||!["standard","moderate","low","very_low"].includes(input.confidence)||!["ipo_discovery","early_technical","developing","mature"].includes(input.maturityStage))return null;
  if(input.riskReward1===null||input.riskReward2===null||!Number.isFinite(input.riskReward1)||!Number.isFinite(input.riskReward2)||input.riskReward1<=0||input.riskReward2<=0)return null;
  const config=input.instrumentConfig??null;
  if(config?.sellable===false)return null;
  const fractional=config?.fractional??false;
  // Generic defaults preserve standard whole-share and Bursa board-lot behaviour.
  // Broker-specific increments and fractional eligibility come only from instrument_config.
  if(input.assetType==="etf"&&!fractional)return null;
  if(input.assetType==="equity"&&!fractional&&!Number.isInteger(input.quantity))return null;
  const lotSize=config?.lotSize??(input.currency==="MYR"?100:input.currency==="USD"?1:null);
  if(lotSize===null||!Number.isFinite(lotSize)||lotSize<=0)return null;
  if(fractional&&Math.abs(input.quantity/lotSize-Math.round(input.quantity/lotSize))>1e-7)return null;
  let fraction=0.30;
  fraction += input.confidence==="moderate"?0.05:input.confidence==="low"?0.10:input.confidence==="very_low"?0.15:0;
  fraction += input.maturityStage==="early_technical"?0.05:input.maturityStage==="developing"?0.05:input.maturityStage==="ipo_discovery"?0.10:0;
  fraction += input.volatilityClass==="high"?0.10:input.volatilityClass==="normal"?0.05:0;
  if(input.riskReward1!==null&&input.riskReward1<1)fraction+=0.10;
  if(input.riskReward2!==null&&input.riskReward2<2)fraction+=0.05;
  fraction=Math.min(0.65,Math.max(0.30,fraction));
  return {
    tp1Fraction:Number(fraction.toFixed(2)),lotSize,tp1Filled:input.tp1Filled===true,
    ...(fractional?{minimumTp1Quantity:lotSize}:input.currency==="USD"?{minimumTp1Quantity:1}:{}),
    ...(config?.minOrderValue!==null&&config?.minOrderValue!==undefined?{minimumTp1OrderValue:config.minOrderValue}:{})
  };
}

function floorToLot(quantity:number,lotSize:number):number {
  const units=Math.floor((quantity+1e-10)/lotSize);
  return Number((units*lotSize).toFixed(8));
}
/**
 * Read-only exit sizing. TP2 is the remainder only after TP1 has filled.
 * If TP2 is reached first, the user still holds the full current quantity.
 * SL is sized against the full current remaining position.
 */
export function calculateExitPlan(input:{
  quantity:number;
  policy?:ExitPolicy|null;
  tp1Price:number|null;
  tp2Price:number|null;
  stopPrice:number|null;
  currentPrice?:number|null;
  /** Only a fresh, dated exchange daily close may activate a trigger. */
  priceIsFresh?:boolean;
  sellable?:boolean;
  policySource?:"automatic";
  averageCost?:number|null;
  currency?:"USD"|"MYR";
  assetType?:"equity"|"etf";
  usdMyrRate?:number|null;
}):ExitPlan {
  const quantity=valid(input.quantity)?input.quantity:0;
  const projectLeg=(qty:number|null,price:number|null,sellPctOfCurrent:number|null,sellPctOfRemaining:number|null):ExitProjectionLeg=>{
    if(qty===null||qty<=0||price===null||!valid(price)||input.averageCost===null||input.averageCost===undefined||!valid(input.averageCost)||!input.currency||!input.assetType)
      return {quantity:qty,sellPctOfCurrent,sellPctOfRemaining,grossProceeds:null,estimatedFees:null,netProceeds:null,grossPnl:null,netPnl:null};
    let fees:FeeEstimate|null=null;
    try { fees=estimateMoomooMySellFees({market:input.currency==="USD"?"US":"MY",instrument:input.assetType==="etf"?"etf":"equity",quantity:qty,price,usdMyr:input.usdMyrRate??null}); } catch { fees=null; }
    const grossProceeds=qty*price,grossPnl=(price-input.averageCost)*qty;
    return {quantity:qty,sellPctOfCurrent,sellPctOfRemaining,grossProceeds,estimatedFees:fees,netProceeds:fees?.netProceeds??null,grossPnl,netPnl:fees?.netProceeds===null||fees===null?null:fees.netProceeds-input.averageCost*qty};
  };
  const buildProjection=(tp1Qty:number|null,tp2Qty:number|null,stopQty:number|null,includeTp1InCumulative=false):ExitProjection=>{
    const pct=(qty:number|null)=>qty===null||quantity<=0?null:qty/quantity*100;
    const tp1=projectLeg(tp1Qty,input.tp1Price,pct(tp1Qty),null);
    const tp2=projectLeg(tp2Qty,input.tp2Price,pct(tp2Qty),tp2Qty!==null&&tp2Qty>0?100:null);
    const stop=projectLeg(stopQty,input.stopPrice,pct(stopQty),null);
    const tp2CumulativeGrossPnl=tp2.grossPnl===null||(includeTp1InCumulative&&tp1.grossPnl===null)?null:tp2.grossPnl+(includeTp1InCumulative?tp1.grossPnl!:0);
    const tp2CumulativeNetPnl=tp2.netPnl===null||(includeTp1InCumulative&&tp1.netPnl===null)?null:tp2.netPnl+(includeTp1InCumulative?tp1.netPnl!:0);
    const tp2CumulativeEstimatedFees=tp2.estimatedFees===null||(includeTp1InCumulative&&tp1.estimatedFees===null)?null:tp2.estimatedFees.totalKnownFees+(includeTp1InCumulative?tp1.estimatedFees!.totalKnownFees:0);
    return {tp1,tp2,stop,tp2CumulativeGrossPnl,tp2CumulativeNetPnl,tp2CumulativeEstimatedFees,basis:"average_cost",note:"Gross P/L is price movement against average cost. Net P/L deducts estimated Moomoo sell fees. The cumulative TP2 result combines TP1 and TP2 only when both partial exits are planned in this cycle; if TP1 was already recorded, historical TP1 P/L is not reconstructed. US net P/L is withheld when USD/MYR stamp-duty conversion is unavailable."};
  };
  if(!input.policy||!Number.isFinite(input.policy.tp1Fraction)||input.policy.tp1Fraction<=0||input.policy.tp1Fraction>=1||!valid(input.policy.lotSize)){
    const stopPrice=valid(input.stopPrice??Number.NaN)?input.stopPrice!:null;
    const currentPrice=valid(input.currentPrice??Number.NaN)?input.currentPrice!:null;
    const stopTriggered=input.sellable!==false&&input.priceIsFresh===true&&stopPrice!==null&&currentPrice!==null&&currentPrice<=stopPrice;
    return {
      configured:false,
      decision:stopTriggered
        ?{status:"sell_all_stop",quantity,triggerPrice:stopPrice,reason:"The latest fresh daily close is at or below the active protective stop. Review the full remaining position; this is a read-only advisory, not an order."}
        :{status:"unavailable",quantity:null,triggerPrice:null,reason:"The TP allocation is unavailable because structural targets or the instrument trading increment are incomplete. The protective stop remains independently monitored."},
      policySource:"unavailable",quantity,lotSize:null,tp1Fraction:null,tp1ActualFraction:null,tp1AlreadyFilled:false,
      tp1Quantity:null,tp1Remaining:null,tp2QuantityAfterTp1:null,slQuantity:quantity>0?quantity:null,
      tp1EstimatedProceeds:null,tp2EstimatedProceedsAfterTp1:null,
      slEstimatedProceeds:stopPrice!==null&&quantity>0?quantity*stopPrice:null,
      projection:buildProjection(null,null,stopPrice!==null&&quantity>0?quantity:null),
      notes:["The full TP ladder is unavailable because a clean target or valid instrument increment is missing. The protective stop remains active independently; no TP percentage is fabricated."],
    };
  }
  const tp1AlreadyFilled=input.policy.tp1Filled===true;
  let tp1Quantity=tp1AlreadyFilled?0:floorToLot(quantity*input.policy.tp1Fraction,input.policy.lotSize);
  const minimumTp1Quantity=input.policy.minimumTp1Quantity;
  if(!tp1AlreadyFilled&&tp1Quantity===0&&minimumTp1Quantity!==undefined&&Number.isFinite(minimumTp1Quantity)&&minimumTp1Quantity>0&&quantity>=minimumTp1Quantity*2)tp1Quantity=minimumTp1Quantity;
  const minimumTp1OrderValue=input.policy.minimumTp1OrderValue;
  const tp1BelowMinimumOrderValue=!tp1AlreadyFilled&&tp1Quantity>0&&minimumTp1OrderValue!==undefined&&input.tp1Price!==null&&tp1Quantity*input.tp1Price+1e-10<minimumTp1OrderValue;
  if(tp1BelowMinimumOrderValue)tp1Quantity=0;
  const tp1Remaining=tp1AlreadyFilled?quantity:Number((quantity-tp1Quantity).toFixed(8));
  const tp2QuantityAfterTp1=tp1Remaining;
  const notes:string[]=[];
  if(input.policySource==="automatic")notes.push("TP1 allocation is calculated automatically from technical confidence, price-history maturity, volatility and reward/risk. No manual percentage override is used.");
  if(tp1AlreadyFilled)notes.push("A sell transaction has been recorded since the latest buy. TP1 is treated as completed; TP2 now applies to the current remaining quantity.");
  else if(tp1Quantity===0)notes.push("TP1 partial quantity rounds down to zero at the configured lot size. Skip the TP1 partial trim; TP2 applies to the full current quantity if reached.");
  else if(minimumTp1Quantity!==undefined&&tp1Quantity===minimumTp1Quantity&&floorToLot(quantity*input.policy.tp1Fraction,input.policy.lotSize)===0)notes.push("The calculated TP1 quantity rounded to zero, so the minimum whole-share quantity is used while retaining at least one share.");
  if(tp1Quantity>0&&tp1Remaining>0)notes.push("TP2 quantity assumes TP1 has already filled. If price reaches TP2 before TP1, TP2 applies to the full then-remaining quantity.");
  if(tp2QuantityAfterTp1>0&&Math.abs(tp2QuantityAfterTp1/input.policy.lotSize-Math.round(tp2QuantityAfterTp1/input.policy.lotSize))>1e-8)notes.push("The TP2 remainder is not a whole configured lot; broker odd-lot rules may apply. SL still covers the full current remaining quantity.");
  if(tp1Quantity===quantity)notes.push("TP1 would close the entire position after lot rounding; review the configured percentage.");
  let decision:ExitDecision;
  if(input.sellable===false) decision={status:"unavailable",quantity:null,triggerPrice:null,reason:"This holding is marked non-sellable; no exit action is proposed."};
  else if(input.priceIsFresh!==true||input.currentPrice===null||input.currentPrice===undefined||!Number.isFinite(input.currentPrice)||input.currentPrice<=0) decision={status:"unavailable",quantity:null,triggerPrice:null,reason:"A fresh, dated exchange daily close is required before an exit trigger can be evaluated."};
  else if(input.stopPrice!==null&&input.currentPrice<=input.stopPrice) decision={status:"sell_all_stop",quantity,triggerPrice:input.stopPrice,reason:"The latest fresh daily close is at or below the effective stop. Review selling the full current remaining position."};
  else if(input.tp2Price!==null&&input.currentPrice>=input.tp2Price) decision={status:"sell_tp2_remaining",quantity,triggerPrice:input.tp2Price,reason:"TP2 is reached. Sell the full current remaining quantity; if TP1 was not filled first, this is the full current position."};
  else if(input.tp1Price!==null&&input.currentPrice>=input.tp1Price&&!tp1AlreadyFilled&&tp1Quantity>0) decision={status:"sell_tp1_partial",quantity:tp1Quantity,triggerPrice:input.tp1Price,reason:"TP1 is reached. Sell the configured rounded partial quantity and retain the balance for TP2."};
  else decision={status:"hold",quantity:0,triggerPrice:null,reason:tp1AlreadyFilled?"TP1 is already marked filled and TP2/stop has not triggered; hold the remaining position.":tp1BelowMinimumOrderValue?"The calculated TP1 sell value is below the broker minimum; hold pending TP2 or stop.":tp1Quantity===0?"No valid TP1 partial quantity is available at the configured lot increment; hold pending TP2 or stop.":"No TP1, TP2 or stop trigger has been reached on the latest fresh daily close."};
  return {
    configured:true,decision,policySource:input.policySource??"automatic",quantity,lotSize:input.policy.lotSize,tp1Fraction:input.policy.tp1Fraction,tp1ActualFraction:tp1AlreadyFilled||quantity<=0?null:tp1Quantity/quantity,tp1AlreadyFilled,
    tp1Quantity,tp1Remaining,tp2QuantityAfterTp1,
    slQuantity:quantity,
    tp1EstimatedProceeds:tp1AlreadyFilled||input.tp1Price===null?null:tp1Quantity*input.tp1Price,
    tp2EstimatedProceedsAfterTp1:input.tp2Price===null?null:tp2QuantityAfterTp1*input.tp2Price,
    slEstimatedProceeds:input.stopPrice===null?null:quantity*input.stopPrice,
    projection:buildProjection(tp1AlreadyFilled?0:tp1Quantity,tp2QuantityAfterTp1,quantity>0&&input.stopPrice!==null?quantity:null,!tp1AlreadyFilled&&tp1Quantity>0),
    notes,
  };
}

export interface TargetAnchor {
  asOfDate: string;
  takeProfit1: number;
  takeProfit2: number;
}

/**
 * Preserve the first valid target ladder recorded for the current purchase
 * cycle. Current price may change reward/risk, but cannot drag the targets
 * toward price. A new purchase cycle supplies a new anchor upstream.
 */
export function calculateAnchoredTargets(
  anchor: TargetAnchor,
  currentPrice: number | null,
  stopLoss: number | null,
  currentNote: string,
  candidateTargets?: { takeProfit1: number | null; takeProfit2: number | null },
): { takeProfit1: number; takeProfit2: number; riskReward1: number | null; riskReward2: number | null; note: string } | null {
  if (!anchor.asOfDate || !Number.isFinite(anchor.takeProfit1) || !Number.isFinite(anchor.takeProfit2) ||
      anchor.takeProfit1 <= 0 || anchor.takeProfit2 <= anchor.takeProfit1) return null;

  // Targets are monotonic within a purchase cycle: a weaker close cannot pull
  // either objective down, while a newly calculated higher objective may raise
  // it. Only persist a coherent ladder (TP2 must remain above TP1).
  const tp1AlreadyReached = currentPrice !== null && Number.isFinite(currentPrice) && currentPrice >= anchor.takeProfit1;
  const tp2AlreadyReached = currentPrice !== null && Number.isFinite(currentPrice) && currentPrice >= anchor.takeProfit2;
  let takeProfit1 = !tp1AlreadyReached && candidateTargets?.takeProfit1 !== null && candidateTargets?.takeProfit1 !== undefined &&
    Number.isFinite(candidateTargets.takeProfit1) && candidateTargets.takeProfit1 > anchor.takeProfit1
      ? candidateTargets.takeProfit1 : anchor.takeProfit1;
  let takeProfit2 = !tp2AlreadyReached && candidateTargets?.takeProfit2 !== null && candidateTargets?.takeProfit2 !== undefined &&
    Number.isFinite(candidateTargets.takeProfit2) && candidateTargets.takeProfit2 > anchor.takeProfit2
      ? candidateTargets.takeProfit2 : anchor.takeProfit2;
  if (takeProfit2 <= takeProfit1) {
    takeProfit1 = anchor.takeProfit1;
    takeProfit2 = anchor.takeProfit2;
  }

  const risk = currentPrice !== null && stopLoss !== null && Number.isFinite(currentPrice) &&
    Number.isFinite(stopLoss) && currentPrice > stopLoss ? currentPrice - stopLoss : null;
  return {
    takeProfit1,
    takeProfit2,
    riskReward1: risk !== null && takeProfit1 > currentPrice! ? (takeProfit1 - currentPrice!) / risk : null,
    riskReward2: risk !== null && takeProfit2 > currentPrice! ? (takeProfit2 - currentPrice!) / risk : null,
    note: currentNote + " Target ladder is monotonic within the current purchase cycle (first valid plan " + anchor.asOfDate + "): price-only declines cannot lower TP1 or TP2; higher valid objectives may raise unreached targets, while reached targets are frozen.",
  };
}

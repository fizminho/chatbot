import type { Candle } from "./indicators";
import { calculateIndicatorsV2, type IndicatorSnapshotV2 } from "./indicators-v2";
import { classifyRegime, regimeInputFromIndicators, type MarketRegime } from "./regime";
import { calculateV2Features } from "./features";
import { calculateDecisionScore } from "./decision/score";

export interface HistoricalTechnicalSnapshot {
  asOfDate:string;
  close:number;
  regime:MarketRegime;
  regimeCandidate:MarketRegime;
  regimeConfirmed:boolean;
  technicalScore:number|null;
  coverage:number;
  conviction:"high"|"medium"|"low"|"none";
  rsi14:number|null;
  adx14:number|null;
  sma60:number|null;
  macdHistogram:number|null;
  volumeRatio:number|null;
  relativeStrength60:number|null;
  barsAvailable:number;
  posture:"bullish_bias"|"constructive"|"mixed"|"weak"|"bearish_bias"|"insufficient_data";
}
export interface HistoricalTechnicalTimeline {
  snapshots:HistoricalTechnicalSnapshot[];
  requestedSessions:number;
  evaluatedSessions:number;
  firstEvaluatedDate:string|null;
  lastEvaluatedDate:string|null;
  notes:string[];
}
function posture(score:number|null):HistoricalTechnicalSnapshot["posture"]{
  if(score===null||!Number.isFinite(score))return "insufficient_data";
  if(score>=0.45)return "bullish_bias";
  if(score>=0.1)return "constructive";
  if(score>-0.1)return "mixed";
  if(score>-0.45)return "weak";
  return "bearish_bias";
}
/** Each snapshot is rebuilt from a strict candle prefix ending on its as-of date. */
export function calculateHistoricalTechnicalTimeline(candles:Candle[],entryDate:string,exitDate:string):HistoricalTechnicalTimeline{
  const validDate=(v:string)=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
  if(!validDate(entryDate)||!validDate(exitDate)||exitDate<entryDate)throw new Error("Invalid historical technical replay dates.");
  const ordered=candles.filter(c=>typeof c.date==="string"&&validDate(c.date)&&c.date<=exitDate)
    .map(c=>c).sort((a,b)=>(a.date??"").localeCompare(b.date??""));
  const requested=ordered.filter(c=>c.date!>=entryDate&&c.date!<=exitDate);
  if(requested.length>260)throw new Error("Historical technical replay is limited to 260 trading sessions.");
  const snapshots:HistoricalTechnicalSnapshot[]=[];
  let previousRegimeInput:ReturnType<typeof regimeInputFromIndicators>|null=null;
  for(let index=0;index<ordered.length;index++){
    const candle=ordered[index],prefix=ordered.slice(0,index+1);
    const indicators:IndicatorSnapshotV2=calculateIndicatorsV2(prefix);
    const currentRegimeInput=regimeInputFromIndicators(indicators);
    const regimeAssessment=classifyRegime(currentRegimeInput,previousRegimeInput);
    previousRegimeInput=currentRegimeInput;
    if(candle.date!<entryDate)continue;
    const features=calculateV2Features({indicators,regime:regimeAssessment.regime,stopLoss:null,riskReward1:null});
    const scored=calculateDecisionScore(features,null);
    snapshots.push({
      asOfDate:candle.date!,close:candle.close,regime:regimeAssessment.regime,
      regimeCandidate:regimeAssessment.candidate,regimeConfirmed:regimeAssessment.confirmed,
      technicalScore:scored.score,coverage:scored.coverage,conviction:scored.conviction,
      rsi14:indicators.rsi14,adx14:indicators.adx14,sma60:indicators.sma60,
      macdHistogram:indicators.macd.histogram,volumeRatio:indicators.volumeRatio,
      relativeStrength60:indicators.relativeStrength60,barsAvailable:indicators.barsAvailable,
      posture:posture(scored.score),
    });
  }
  return {snapshots,requestedSessions:requested.length,evaluatedSessions:snapshots.length,
    firstEvaluatedDate:snapshots[0]?.asOfDate??null,lastEvaluatedDate:snapshots[snapshots.length-1]?.asOfDate??null,
    notes:["Each snapshot uses only candles dated on or before its as-of date.",
      "Technical score is a partial technical research score, not a probability or a full Sembang decision.",
      "Relative strength is unavailable without a separately supplied historical benchmark series.",
      "Portfolio exposure, holdings, historical news, event dates, fees, stop status and historical FX are not reconstructed.",
      "Missing inputs reduce score coverage; no ADD_CANDIDATE or trade action is inferred."]};
}

import type { Candle } from "../indicators";
import { calculateIndicators } from "../indicators";
import { calculateIndicatorsV2 } from "../indicators-v2";
import { classifyRegime, regimeInputFromIndicators, type MarketRegime, type RegimeInput } from "../regime";
import { calculateBracketV2, type BracketV2Result } from "../brackets-v2";
import { classifyTickMarket } from "../ticks";
import { classifyDropCause, type DropCauseResult } from "./drop-cause";
import { assessLoserTrendAndStabilisation, type LoserTrendAssessment } from "./stabilisation";
import { buildLosersPlan, type LosersPlanResult } from "./plan";

export interface LosersAssessmentInput {
  market: "US" | "MY";
  candles: Candle[];
  benchmarkCandles: Candle[] | null;
  exchangeName: string | null;
  fullExchangeName: string | null;
  liquidityPassed: boolean;
  materialNegativeNews: boolean | null;
  earningsEvent?: boolean;
  unexplainedGap?: boolean;
  sessionsSinceDrop?: number;
  previousRegimeInput?: RegimeInput | null;
}
export interface LosersAssessment {
  status: "ready" | "insufficient_data";
  drop: DropCauseResult;
  trend: LoserTrendAssessment;
  regime: MarketRegime;
  regimeCandidate: MarketRegime;
  regimeEvidence: RegimeInput | null;
  regimeConfirmed: boolean;
  highVol: boolean | null;
  relativeStrength60: number | null;
  relativeStrengthOk: boolean | null;
  bracket: BracketV2Result;
  plan: LosersPlanResult;
  notes: string[];
}
/** Lowest valid low across the latest five sessions, used as the stop anchor. */
export function getLoserStopAnchorLow(candles: Candle[]): number | null {
  const recent = candles.slice(-5);
  if (recent.length !== 5 || recent.some(candle =>
    typeof candle.low !== "number" || !Number.isFinite(candle.low) || candle.low <= 0
  )) return null;
  return Math.min(...recent.map(candle => candle.low));
}

/** Half the 95th-percentile overnight gap, converted from percent to price units. */
export function getLoserGapBuffer(close: number, p95AbsGapPct: number | null): number {
  if (!Number.isFinite(close) || close <= 0 || p95AbsGapPct === null ||
      !Number.isFinite(p95AbsGapPct) || p95AbsGapPct < 0) return 0;
  return close * p95AbsGapPct / 200;
}

const nullPlan: LosersPlanResult = {
  losersVerdict:"insufficient_data",legacyVerdict:"insufficient_data",trigger:null,triggerText:"Plan pending sufficient market data.",
  stopLoss:null,target:null,riskReward:null,volatilitySizeFactor:1,tickSize:null,
  reasons:["A valid daily candle history is required."],
};

export function buildLosersAssessment(input: LosersAssessmentInput): LosersAssessment {
  const currency = input.market === "MY" ? "MYR" : "USD";
  const latest = input.candles[input.candles.length - 1];
  const drop = classifyDropCause(input.candles, input.benchmarkCandles);
  const trend = assessLoserTrendAndStabilisation(input.candles, drop.dropCause,
    drop.dropCause === "capitulation" && latest ? { high: latest.high, low: latest.low } : null);
  if (!latest || input.candles.length < 60) {
    const emptyBracket: BracketV2Result = {
      status:"insufficient_data",stopLoss:null,stopBasis:null,lossCapBinding:false,volatilityClass:null,atrMultiplier:null,
      tickSize:null,tickSource:null,tickNote:null,takeProfit1:null,takeProfit2:null,riskReward1:null,riskReward2:null,
      targetMethod:null,target2Method:null,resistanceCandidates:[],recentHigherLow:null,breakevenWinRateGross:null,
      breakevenWinRateNet:null,feeEstimateComplete:false,feeNote:null,note:"At least 60 daily bars are required for the Daily Losers v2 assessment.",
    };
    return {status:"insufficient_data",drop,trend,regime:"UNKNOWN",regimeCandidate:"UNKNOWN",regimeEvidence:null,regimeConfirmed:false,highVol:null,
      relativeStrength60:null,relativeStrengthOk:null,bracket:emptyBracket,plan:nullPlan,notes:["Insufficient daily history; no candidate status is possible."]};
  }

  let legacy, indicatorsV2;
  try {
    legacy = calculateIndicators(input.candles);
    indicatorsV2 = calculateIndicatorsV2(input.candles, input.benchmarkCandles);
  } catch {
    const emptyBracket: BracketV2Result = {
      status:"insufficient_data",stopLoss:null,stopBasis:null,lossCapBinding:false,volatilityClass:null,atrMultiplier:null,
      tickSize:null,tickSource:null,tickNote:null,takeProfit1:null,takeProfit2:null,riskReward1:null,riskReward2:null,
      targetMethod:null,target2Method:null,resistanceCandidates:[],recentHigherLow:null,breakevenWinRateGross:null,
      breakevenWinRateNet:null,feeEstimateComplete:false,feeNote:null,note:"Invalid OHLCV evidence; structural levels are withheld.",
    };
    return {status:"insufficient_data",drop,trend,regime:"UNKNOWN",regimeCandidate:"UNKNOWN",regimeEvidence:null,regimeConfirmed:false,highVol:null,
      relativeStrength60:null,relativeStrengthOk:null,bracket:emptyBracket,plan:nullPlan,notes:["Malformed daily candles; no candidate status is possible."]};
  }

  const regimeEvidence = regimeInputFromIndicators(indicatorsV2);
  const regimeAssessment = classifyRegime(regimeEvidence,input.previousRegimeInput);
  const tickMarket = classifyTickMarket(currency, input.exchangeName, input.fullExchangeName);
  const bracket = calculateBracketV2({
    assetType:"equity",currency,market:tickMarket,last:latest.close,averageCost:latest.close,
    atr14:indicatorsV2.atr14,swingLow20:indicatorsV2.donchian20.low,candles:input.candles,
    indicatorsV2,regime:regimeAssessment.regime,atrPctPercentile:indicatorsV2.atrPctPercentile,
    p95AbsGapPct:indicatorsV2.p95AbsGapPct,high52Week:indicatorsV2.high52Week,
    bollingerUpper20:legacy.bollinger20.upper,
  });
  const relativeStrength60 = indicatorsV2.relativeStrength60;
  // Initial research threshold: no worse than -10 percentage points of 60-session excess return.
  const relativeStrengthOk = relativeStrength60 === null ? null : relativeStrength60 >= -0.10;
  const highVol = regimeAssessment.highVol;
  const plan = buildLosersPlan({
    candles:input.candles,market:tickMarket,currency,assetType:"equity",drop,trend,
    sessionsSinceDrop:input.sessionsSinceDrop ?? 0,earningsEvent:input.earningsEvent ?? false,
    materialNegativeNews:input.materialNegativeNews,unexplainedGap:input.unexplainedGap ?? false,
    liquidityPassed:input.liquidityPassed,relativeStrengthOk,
    capitulationLow:getLoserStopAnchorLow(input.candles),
    gapBuffer:getLoserGapBuffer(latest.close,indicatorsV2.p95AbsGapPct),
    resistanceCandidates:bracket.resistanceCandidates,
    regime:regimeAssessment.regime,highVol:highVol === true,
  });
  const notes = [
    "Research classification under Daily Losers v2; v1 sizing is shown for reference.",
    "Market-wide relative-strength gate uses an initial -10 percentage-point 60-session excess-return threshold.",
    ...(drop.benchmarkAvailable ? [] : ["Benchmark unavailable or not date-aligned; market-relative cause and relative strength are not assumed."]),
    ...(!regimeAssessment.confirmed ? ["Regime candidate is unconfirmed because a prior consecutive-close snapshot is not supplied."] : []),
  ];
  return {
    status:"ready",drop,trend,regime:regimeAssessment.regime,regimeCandidate:regimeAssessment.candidate,regimeEvidence,
    regimeConfirmed:regimeAssessment.confirmed,highVol,relativeStrength60,relativeStrengthOk,bracket,plan,notes,
  };
}

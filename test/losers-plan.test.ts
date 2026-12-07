import { describe, expect, it } from "vitest";
import { buildLosersPlan, mapLosersVerdictToLegacy } from "../src/calc/losers/plan";
import type { Candle } from "../src/calc/indicators";
import type { DropCauseResult } from "../src/calc/losers/drop-cause";
import type { LoserTrendAssessment } from "../src/calc/losers/stabilisation";

const candles: Candle[] = Array.from({length: 80}, (_, i) => ({
  high: 100 + i * .2 + 1, low: 100 + i * .2 - 1, close: 100 + i * .2, volume: 1000,
}));
const drop = (dropCause: DropCauseResult["dropCause"]): DropCauseResult => ({
  dropCause, retDay: -.04, gapPct: -.01, intradayPct: -.03, gapShare: .25, relVolume: 1.2,
  beta60: 1, marketRetDay: -.01, residual: -.03, residualZ: -2.5, drawdown20: -.04,
  atrPct: .02, benchmarkAvailable: true, reason: "fixture",
});
const trend = (overrides: Partial<LoserTrendAssessment> = {}): LoserTrendAssessment => ({
  trendContext: "pullback_in_uptrend", sma50: 110, sma50Slope: .1, sma60: 109, sma60Slope: .1,
  sma200: 100, sma200Slope: .1, atr14: 2, drawdownAtr: 1.2, new20BarLowWithin3Bars: false,
  stabilisation: {higherLow:true,volumeContractionAfterSpike:true,rsiTurnedUp:false,reclaim:false},
  stabilisationCount: 2, requiredStabilisationCount: 2, stabilised: true, ...overrides,
});
const input = (cause: DropCauseResult["dropCause"]) => ({
  candles: candles.map(c => ({...c})), market: "US_NMS" as const, currency: "USD" as const, assetType: "equity" as const,
  drop: drop(cause), trend: trend(), sessionsSinceDrop: 5, materialNegativeNews: false,
  liquidityPassed: true, relativeStrengthOk: true, capitulationLow: 113.5, gapBuffer: 0,
  resistanceCandidates: [180],
});

describe("Daily Losers plan and verdict", () => {
  it("blocks failed hard liquidity gates", () => expect(buildLosersPlan({...input("market_wide"),liquidityPassed:false}).losersVerdict).toBe("blocked_liquidity"));
  it("maps every Daily Losers verdict conservatively to the legacy vocabulary",()=>{
    const cases=[
      ["candidate_stabilising","potential_setup"],
      ["watch_trigger_pending","wait_for_better_entry"],
      ["watch_only","wait_for_better_entry"],
      ["avoid_falling_knife","avoid_adding_risk"],
      ["avoid_news_driven","avoid_adding_risk"],
      ["blocked_liquidity","insufficient_data"],
      ["insufficient_data","insufficient_data"],
    ] as const;
    for(const [shadow,legacy] of cases)expect(mapLosersVerdictToLegacy(shadow)).toBe(legacy);
  });

  it("fails closed on insufficient history and unknown trend", () => {
    expect(buildLosersPlan({...input("market_wide"),candles:candles.slice(0,59)}).losersVerdict).toBe("insufficient_data");
    expect(buildLosersPlan({...input("market_wide"),trend:trend({trendContext:"unknown"})}).losersVerdict).toBe("insufficient_data");
  });
  it("blocks a confirmed breakdown", () => expect(buildLosersPlan({...input("drift_selloff"),trend:trend({trendContext:"breakdown"})}).losersVerdict).toBe("avoid_falling_knife"));
  it("blocks material negative news and enforces the gap waiting period", () => {
    expect(buildLosersPlan({...input("gap_event"),materialNegativeNews:true}).losersVerdict).toBe("avoid_news_driven");
    expect(buildLosersPlan({...input("gap_event"),sessionsSinceDrop:2}).losersVerdict).toBe("avoid_news_driven");
    expect(buildLosersPlan({...input("gap_event"),sessionsSinceDrop:4,earningsEvent:true}).losersVerdict).toBe("avoid_news_driven");
  });
  it("fails closed when required recent-news evidence is unavailable", () => {
    expect(buildLosersPlan({...input("gap_event"),materialNegativeNews:null,sessionsSinceDrop:10}).losersVerdict).toBe("watch_only");
    expect(buildLosersPlan({...input("drift_selloff"),materialNegativeNews:null}).losersVerdict).toBe("watch_only");
  });
  it("extends unexplained large gap events to five sessions", () => {
    expect(buildLosersPlan({...input("gap_event"),unexplainedGap:true,sessionsSinceDrop:4}).losersVerdict).toBe("avoid_news_driven");
    expect(buildLosersPlan({...input("gap_event"),unexplainedGap:true,sessionsSinceDrop:5}).losersVerdict).toBe("watch_trigger_pending");
  });
  it("halves size in confirmed TREND_DOWN or high-volatility regimes", () => {
    const trendDown=buildLosersPlan({...input("market_wide"),regime:"TREND_DOWN"});
    const highVol=buildLosersPlan({...input("market_wide"),highVol:true});
    expect(trendDown.volatilitySizeFactor).toBe(0.5);
    expect(highVol.volatilitySizeFactor).toBe(0.5);
  });

  it("requires three stabilisation signals for drift selloffs", () => {
    expect(buildLosersPlan({...input("drift_selloff"),trend:trend({stabilisationCount:2})}).losersVerdict).toBe("avoid_falling_knife");
  });
  it("requires capitulation confirmation above the prior high", () => {
    const data=input("capitulation");data.candles[data.candles.length-1].close=100;
    expect(buildLosersPlan(data).losersVerdict).toBe("watch_only");
  });
  it("requires structural 2R and otherwise remains watch only", () => {
    expect(buildLosersPlan({...input("market_wide"),resistanceCandidates:[120]}).losersVerdict).toBe("watch_only");
  });
  it("uses a pending trigger until close and volume confirm", () => {
    const data=input("market_wide");
    const pending=buildLosersPlan(data);
    expect(pending.losersVerdict).toBe("watch_trigger_pending");
    expect(pending.trigger).not.toBeNull();
    expect(pending.stopLoss).toBeLessThan(data.candles.at(-1)!.close);
  });
  it("never upgrades when the trigger is met unless every other gate passes", () => {
    const data=input("market_wide");
    data.candles[data.candles.length-1].close=117;
    data.candles[data.candles.length-1].high=118;
    const result=buildLosersPlan(data);
    expect(result.losersVerdict).toBe("candidate_stabilising");
  });
});

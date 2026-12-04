import { describe, expect, it } from "vitest";
import { updateTrailingStateV2, type TrailingStateV2 } from "../src/calc/trailing-v2";

const previous:TrailingStateV2={
 ticker:"AAPL",quantity:10,averageCost:100,highestClose:120,highWatermarkDate:"2026-11-30",
 highestHigh:123,highWatermarkHighDate:"2026-11-30",highestCloseV2:120,highWatermarkCloseDate:"2026-11-30",watermarkMode:"high",initialRiskPerShare:100,trailingStop:110,lastClose:118,
 lastCandleDate:"2026-11-30",atrMultiplier:3,updatedAt:"2026-11-30T23:00:00Z",
};
const run=(overrides:Partial<Parameters<typeof updateTrailingStateV2>[0]>={})=>updateTrailingStateV2({
 ticker:"AAPL",quantity:10,averageCost:100,close:119,high:121,atr14:3,technicalStop:108,
 asOf:"2026-12-01",updatedAt:"2026-12-01T23:00:00Z",previous,
 initialRiskPerShare:100,tp1Filled:false,...overrides,
});
describe("high-watermark trailing v2 shadow",()=>{
 it("uses highs rather than closes for the Chandelier watermark",()=>{
  const r=run({high:126,close:120});
  expect(r.highestHigh).toBe(126);
  expect(r.candidateChandelier).toBe(117);
 });
 it("does not reset the global watermark when shares are added",()=>{
  const r=run({quantity:15,averageCost:105,close:112,high:114,newLotEntryPrice:112});
  expect(r.resetReason).toBe("added_shares");
  expect(r.highestHigh).toBe(123);
  expect(r.effectiveStop).toBeGreaterThanOrEqual(previous.trailingStop!);
  expect(r.lotProtectiveStop).toBe(103);
 });
 it("ratchets to the highest of prior stop, chandelier and technical stop",()=>{
  const r=run({high:130,close:128,atr14:2,technicalStop:115});
  expect(r.effectiveStop).toBe(124);
  expect(r.effectiveStop).toBeGreaterThanOrEqual(previous.trailingStop!);
 });
 it("tightens to 2 ATR after TP1 and applies breakeven floor after +1.5R",()=>{
  const r=run({high:140,close:138,atr14:2,tp1Filled:true,initialRiskPerShare:20});
  expect(r.atrMultiplier).toBe(2);
  expect(r.effectiveStop).toBeGreaterThanOrEqual(100);
 });
 it("keeps the prior state for an out-of-order candle",()=>{
  const r=run({asOf:"2026-11-29",high:200,close:190});
  expect(r.state).toEqual(previous);
  expect(r.changed).toBe(false);
  expect(run({asOf:"2026-11-29",high:200,close:190,newLotEntryPrice:112,atr14:3}).lotProtectiveStop).toBe(103);
 });
 it("flags a fresh intraday stop breach as informational only",()=>{
  const now=Date.parse("2026-12-01T12:00:00Z");
  const r=run({regularMarketPrice:100,regularMarketTime:now/1000-60,nowEpochMs:now});
  expect(r.intradayStopBreachPossible).toBe(true);
 });
 it("flags a stalled position only when the score is supplied and non-positive",()=>{
  expect(run({barsHeld:35,decisionScore:0,close:101,atr14:3}).timeStopAdvisory).toBe(true);
  expect(run({barsHeld:35,decisionScore:null,close:101,atr14:3}).timeStopAdvisory).toBe(false);
 });
 it("supports a close watermark without losing the separate high series",()=>{
  const r=updateTrailingStateV2({ticker:"AAPL",quantity:10,averageCost:100,close:119,high:126,atr14:3,technicalStop:108,asOf:"2026-12-01",updatedAt:"now",previous:null,initialRiskPerShare:100,tp1Filled:false,watermark:"close"});
  expect(r.watermarkMode).toBe("close");
  expect(r.watermarkValue).toBe(119);
  expect(r.highestHigh).toBe(126);
  expect(r.candidateChandelier).toBe(110);
 });
 it("seeds the high watermark from available holding-lifecycle candles",()=>{
  const r=updateTrailingStateV2({ticker:"AAPL",quantity:10,averageCost:100,close:120,high:122,atr14:2,technicalStop:108,asOf:"2026-12-01",updatedAt:"now",previous:null,historicalHighestHigh:150,historicalHighestHighDate:"2026-11-15",initialRiskPerShare:10,tp1Filled:false});
  expect(r.highestHigh).toBe(150);
  expect(r.state?.highWatermarkHighDate).toBe("2026-11-15");
 });
 it("rounds Bursa lot stops down and a binding breakeven floor up",()=>{
  const state={...previous,averageCost:100.01,highestHigh:140,highestCloseV2:140,initialRiskPerShare:20,trailingStop:80};
  const r=run({previous:state,averageCost:100.01,close:138,high:140,atr14:20,technicalStop:80,
   initialRiskPerShare:20,tp1Filled:true,newLotEntryPrice:100.01,currency:"MYR",assetType:"equity",market:"BURSA"});
  expect(r.breakevenFloor).toBe(100.01);
  expect(r.effectiveStop).toBe(100.02);
  expect(r.lotProtectiveStop).toBe(60);
 });
 it("clears state after full exit",()=>{
  expect(run({quantity:0}).state).toBeNull();
 });
});

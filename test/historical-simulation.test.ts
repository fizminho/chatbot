import {describe,expect,it} from "vitest";
import {calculateHistoricalSimulation} from "../src/calc/historical-simulation";
const candles=[
 {date:"2026-06-01",open:10,high:10.5,low:9.8,close:10},
 {date:"2026-06-02",open:10,high:11,low:9.9,close:10.8},
 {date:"2026-06-03",open:10.8,high:11.2,low:10.2,close:10.5},
 {date:"2026-06-04",open:10.5,high:10.7,low:9.5,close:10},
 {date:"2026-06-05",open:10,high:12,low:9.9,close:11.5},
];
describe("historical price simulation",()=>{
 it("calculates close-to-close P/L and post-entry OHLC excursions",()=>{
  const r=calculateHistoricalSimulation({ticker:"TEST",market:"US",currency:"USD",entryDate:"2026-06-01",exitDate:"2026-06-05",quantity:10,candles});
  expect(r).not.toBeNull();
  expect(r).toMatchObject({entryPrice:10,exitPrice:11.5,investedValue:100,endingValue:115,profitLoss:15,tradingSessions:4});
  expect(r!.returnPct).toBeCloseTo(15,10);
  expect(r!.maxFavourableExcursionPct).toBeCloseTo(20);
  expect(r!.maxAdverseExcursionPct).toBeCloseTo(-5);
  expect(r!.maxPeakToTroughDrawdownPct).toBeCloseTo(-15.1785714286);
 });
 it("excludes entry-day intraday High and Low because entry is at the close",()=>{
  const rows=[
   {date:"2026-07-01",open:10,high:15,low:5,close:10},
   {date:"2026-07-02",open:10,high:11,low:9,close:10.5},
   {date:"2026-07-03",open:10.5,high:10.8,low:9.8,close:10.2},
  ];
  const r=calculateHistoricalSimulation({ticker:"TEST",market:"MY",currency:"MYR",entryDate:"2026-07-01",exitDate:"2026-07-03",quantity:1,candles:rows});
  expect(r).not.toBeNull();
  expect(r!.highestPrice).toBe(11);
  expect(r!.lowestPrice).toBe(9);
  expect(r!.maxFavourableExcursionPct).toBeCloseTo(10);
  expect(r!.maxAdverseExcursionPct).toBeCloseTo(-10);
  expect(r!.peakDate).toBe("2026-07-02");
  expect(r!.maxPeakToTroughDrawdownPct).toBeCloseTo(-10.9090909091);
 });
 it("reports zero MFE when no post-entry daily high exceeds the entry close",()=>{
  const rows=[
   {date:"2026-08-03",open:2.1,high:2.3,low:1.9,close:2.14},
   {date:"2026-08-04",open:2.1,high:2.14,low:1.95,close:2.02},
   {date:"2026-08-05",open:2.02,high:2.1,low:1.85,close:2.03},
  ];
  const r=calculateHistoricalSimulation({ticker:"7277",market:"MY",currency:"MYR",entryDate:"2026-08-03",exitDate:"2026-08-05",quantity:1, candles:rows});
  expect(r).not.toBeNull();
  expect(r!.maxFavourableExcursionPct).toBe(0);
  expect(r!.highestPrice).toBe(2.14);
  expect(r!.maxAdverseExcursionPct).toBeCloseTo(-13.5514018692);
  expect(r!.tradingSessions).toBe(2);
 });
 it("requires exact entry and exit sessions and rejects invalid inputs",()=>{
  expect(calculateHistoricalSimulation({ticker:"TEST",market:"US",currency:"USD",entryDate:"2026-06-06",exitDate:"2026-06-05",quantity:1,candles})).toBeNull();
  expect(calculateHistoricalSimulation({ticker:"TEST",market:"US",currency:"USD",entryDate:"2026-06-02",exitDate:"2026-06-05",quantity:1,candles})).not.toBeNull();
  expect(calculateHistoricalSimulation({ticker:"TEST",market:"US",currency:"USD",entryDate:"2026-06-01",exitDate:"2026-06-05",quantity:0,candles})).toBeNull();
 });
});

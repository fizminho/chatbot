import {describe,expect,it} from "vitest";
import {getBursaEquityTickToPriceRatioPct,getPriceTick} from "../src/calc/ticks";

describe("Bursa ordinary-equity tick schedule",()=>{
 it.each([
  [0.99,0.005],[1,0.01],[9.99,0.01],[10,0.02],[99.98,0.02],[100,0.1]
 ])("uses the official tick size at price %s", (price,tick)=>{
  expect(getPriceTick({currency:"MYR",price,assetType:"equity",market:"BURSA"}).size).toBe(tick);
 });
 it("withholds tick ratio for the undocumented 99.99 price gap",()=>{
  expect(getPriceTick({currency:"MYR",price:99.99,assetType:"equity",market:"BURSA"}).size).toBeNull();
  expect(getBursaEquityTickToPriceRatioPct(99.99)).toBeNull();
 });
 it("calculates the tick-to-price ratio used by the Bursa hard gate",()=>{
  expect(getBursaEquityTickToPriceRatioPct(0.33)).toBeCloseTo(1.5151515);
  expect(getBursaEquityTickToPriceRatioPct(0.34)).toBeCloseTo(1.4705882);
  expect(getBursaEquityTickToPriceRatioPct(1)).toBe(1);
 });
 it("rejects invalid prices through the shared tick lookup",()=>{
  expect(()=>getBursaEquityTickToPriceRatioPct(0)).toThrow(/positive finite price/);
  expect(()=>getBursaEquityTickToPriceRatioPct(Number.NaN)).toThrow(/positive finite price/);
 });
});

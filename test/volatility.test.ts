import {describe,expect,it} from "vitest";
import {classifyVolatility} from "../src/calc/volatility";

describe("ATR-based volatility classification",()=>{
 it("uses the documented absolute ATR percentage bands",()=>{
  expect(classifyVolatility(1.49,null)).toBe("low");
  expect(classifyVolatility(1.5,null)).toBe("normal");
  expect(classifyVolatility(3.99,null)).toBe("normal");
  expect(classifyVolatility(4,null)).toBe("high");
 });
 it("lets extreme ATR percentiles override the absolute bands",()=>{
  expect(classifyVolatility(1,80)).toBe("high");
  expect(classifyVolatility(5,20)).toBe("low");
  expect(classifyVolatility(2.5,79.99)).toBe("normal");
  expect(classifyVolatility(2.5,20.01)).toBe("normal");
 });
 it("returns null when ATR% is unavailable unless a percentile override is available",()=>{
  expect(classifyVolatility(null)).toBeNull();
  expect(classifyVolatility(Number.NaN,null)).toBeNull();
  expect(classifyVolatility(-1,null)).toBeNull();
  expect(classifyVolatility(null,95)).toBe("high");
 });
 it("ignores invalid percentile values and falls back to ATR%",()=>{
  expect(()=>classifyVolatility(4,101)).toThrow(/ATR percentile/);
  expect(()=>classifyVolatility(1,Number.NaN)).toThrow(/ATR percentile/);
 });
});

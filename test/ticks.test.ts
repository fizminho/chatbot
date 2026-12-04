import { describe, expect, it } from "vitest";
import { getTickSize, isValidTickPrice, roundDownToTick, roundToTick, roundUpToTick } from "../src/calc/ticks";

describe("exchange and price-band tick sizes", () => {
  it("uses Bursa general equity RM price bands", () => {
    const tick = (price: number) => getTickSize({ currency: "MYR", price, assetType: "equity" }).tickSize;
    expect(tick(0.99)).toBe(0.005);
    expect(tick(1)).toBe(0.01);
    expect(tick(9.99)).toBe(0.01);
    expect(tick(10)).toBe(0.02);
    expect(tick(99.98)).toBe(0.02);
    expect(tick(100)).toBe(0.1);
  });

  it("uses Bursa equity ETF, bond ETF and ETBS schedules", () => {
    expect(getTickSize({ currency: "MYR", price: 0.99, assetType: "etf" }).tickSize).toBe(0.001);
    expect(getTickSize({ currency: "MYR", price: 1, assetType: "etf" }).tickSize).toBe(0.005);
    expect(getTickSize({ currency: "MYR", price: 2.995, assetType: "etf" }).tickSize).toBe(0.005);
    expect(getTickSize({ currency: "MYR", price: 3, assetType: "etf" }).tickSize).toBe(0.01);
    expect(getTickSize({ currency: "MYR", price: 25, securityType: "bond_etf" }).tickSize).toBe(0.001);
    expect(getTickSize({ currency: "MYR", price: 0.5, securityType: "etbs" }).tickSize).toBe(0.01);
  });

  it("uses current SEC Rule 612 increments pending the November 2027 implementation date", () => {
    expect(getTickSize({ currency: "USD", price: 0.99 }).tickSize).toBe(0.0001);
    expect(getTickSize({ currency: "USD", price: 1 }).tickSize).toBe(0.01);
    expect(getTickSize({ currency: "USD", price: 50 }).tickSize).toBe(0.01);
    expect(getTickSize({ currency: "USD", price: 10, exchange: "BURSA" }).tickSize).toBe(0.02);
  });

  it("does not apply SEC NMS tick sizes to Yahoo-classified OTC securities", () => {
    expect(getTickSize({ currency: "USD", price: 10, exchange: "US_OTC" })).toMatchObject({
      tickSize: null, market: "US_OTC", source: "unavailable",
    });
    expect(getTickSize({ currency: "USD", price: 10, exchange: "UNKNOWN" }).tickSize).toBeNull();
  });

  it("rounds stops down and targets up without floating-point residue", () => {
    expect(roundDownToTick(0.12345, 0.0001)).toBe(0.1234);
    expect(roundUpToTick(0.12345, 0.0001)).toBe(0.1235);
    expect(roundToTick(10.013, 0.02, "nearest")).toBe(10.02);
    expect(roundDownToTick(10.013, 0.02)).toBe(10);
    expect(roundUpToTick(10.013, 0.02)).toBe(10.02);
    expect(isValidTickPrice(10.02, 0.02)).toBe(true);
    expect(isValidTickPrice(10.01, 0.02)).toBe(false);
  });

  it("withholds ticks for non-sellable cash equivalents", () => {
    expect(getTickSize({ currency: "MYR", price: 1, assetType: "mmf" }).tickSize).toBeNull();
  });
});

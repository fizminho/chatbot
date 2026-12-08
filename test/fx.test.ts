import { describe, expect, it, vi } from "vitest";
import { calculateCombinedMyrDisplay, isFxRateFresh } from "../src/calc/fx";
import { getUsdMyrRate } from "../src/data/fx";
import { getCachedYahooDailyData } from "../src/data/yahoo";
import type { KVNamespace } from "../src/types";

describe("display-only USD/MYR conversion", () => {
  it("converts USD and adds native MYR totals without mutating inputs", () => {
    const result = calculateCombinedMyrDisplay(100, 250, 4.2);
    expect(result).toEqual({
      usdTotal: 100,
      myrTotal: 250,
      usdConvertedMyr: 420,
      combinedMyr: 670,
      usdMyrRate: 4.2,
    });
  });

  it("withholds conversion for incomplete or invalid inputs", () => {
    expect(calculateCombinedMyrDisplay(null, 100, 4.2)).toBeNull();
    expect(calculateCombinedMyrDisplay(100, null, 4.2)).toBeNull();
    expect(calculateCombinedMyrDisplay(100, 100, null)).toBeNull();
    expect(calculateCombinedMyrDisplay(-1, 100, 4.2)).toBeNull();
    expect(calculateCombinedMyrDisplay(100, 100, 0)).toBeNull();
    expect(calculateCombinedMyrDisplay(100, 100, 101)).toBeNull();
  });

  it("accepts only valid daily FX dates no more than three calendar days old", () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    expect(isFxRateFresh("2026-12-01", now)).toBe(true);
    expect(isFxRateFresh("2026-11-28", now)).toBe(true);
    expect(isFxRateFresh("2026-11-27", now)).toBe(false);
    expect(isFxRateFresh("2026-12-02", now)).toBe(false);
    expect(isFxRateFresh("2026-02-30", now)).toBe(false);
    const beforeKualaLumpurMidnight = new Date("2026-11-30T23:30:00.000Z");
    expect(isFxRateFresh("2026-12-01", beforeKualaLumpurMidnight, 3, "Asia/Kuala_Lumpur")).toBe(true);
    expect(isFxRateFresh("2026-12-01", beforeKualaLumpurMidnight, 3, "UTC")).toBe(false);
    expect(isFxRateFresh("2026-12-01", now, 3, "Invalid/Timezone")).toBe(false);
  });

  it("fetches Yahoo USD/MYR daily close and caches it for one hour", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
    const values = new Map<string, string>();
    const ttls = new Map<string, number>();
    const putCounts = new Map<string, number>();
    const cache: KVNamespace = {
      async get(key) { return values.get(key) ?? null; },
      async put(key, value, options) {
        values.set(key, value);
        ttls.set(key, options?.expirationTtl ?? 0);
        putCounts.set(key, (putCounts.get(key) ?? 0) + 1);
      },
    };
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      chart: { result: [{
        meta: { currency: "MYR", exchangeTimezoneName: "Asia/Kuala_Lumpur" },
        timestamp: [1795996800],
        indicators: { quote: [{ high: [4.22], low: [4.18], close: [4.2] }] },
      }] },
    }), { status: 200 }));
    const first = await getUsdMyrRate(cache, fetcher as typeof fetch);
    // Simulate the one-hour quote cache expiring while the daily candle remains unchanged.
    values.delete("market:yahoo:daily:v4:MYR=X:ttl3600");
    const second = await getUsdMyrRate(cache, fetcher as typeof fetch);
    const third = await getUsdMyrRate(cache, fetcher as typeof fetch);
    expect(first.rate).toBe(4.2);
    expect(first.asOf).toMatch(/^2026-/);
    expect(first.source).toBe("yahoo");
    expect(second.source).toBe("yahoo");
    expect(third.source).toBe("cache");
    expect(putCounts.get("market:yahoo:evaluation:v1:MYR=X")).toBe(1);
    expect(ttls.get("market:yahoo:daily:v4:MYR=X:ttl3600")).toBe(3600);
    expect(ttls.get("market:yahoo:evaluation:v1:MYR=X")).toBe(31536000);
    expect([...values.keys()].sort()).toEqual(["market:yahoo:daily:v4:MYR=X:ttl3600","market:yahoo:evaluation:v1:MYR=X"].sort());
    const history = await getCachedYahooDailyData("MYR=X", cache);
    expect(history?.candles).toHaveLength(1);
    expect(history?.source).toBe("cache");
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("rejects a Yahoo quote that is not denominated in MYR", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      chart: { result: [{
        meta: { currency: "USD", exchangeTimezoneName: "UTC" },
        timestamp: [1795996800],
        indicators: { quote: [{ high: [1.1], low: [1], close: [1.05] }] },
      }] },
    }), { status: 200 }));
    await expect(getUsdMyrRate(undefined, fetcher as typeof fetch)).rejects.toThrow("invalid USD/MYR rate");
  });
});

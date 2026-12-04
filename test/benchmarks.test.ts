import { describe, expect, it, vi } from "vitest";
import { BENCHMARK_CACHE_TTL_SECONDS, benchmarkSymbolForCurrency, getBenchmarkDailyData, remainingYahooRefreshSlots } from "../src/data/benchmarks";
import type { KVNamespace } from "../src/types";

function benchmarkPayload() {
  return {
    chart: {
      result: [{
        meta: { currency: "MYR", exchangeTimezoneName: "Asia/Kuala_Lumpur" },
        timestamp: [1795900800, 1795987200],
        indicators: {
          quote: [{
            open: [1600, 1602],
            high: [1610, 1612],
            low: [1590, 1592],
            close: [1605, 1608],
            volume: [100000, 110000],
          }],
        },
      }],
    },
  };
}

function cacheFixture() {
  const values = new Map<string, string>();
  const cache = {
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
  } as unknown as KVNamespace;
  return { cache, values };
}

describe("six-hour cached market benchmarks", () => {
  it("maps USD to SPY and MYR to the Yahoo KLCI index", () => {
    expect(benchmarkSymbolForCurrency("USD")).toBe("SPY");
    expect(benchmarkSymbolForCurrency("MYR")).toBe("^KLSE");
    expect(BENCHMARK_CACHE_TTL_SECONDS).toBe(21600);
    expect(remainingYahooRefreshSlots(0)).toBe(12);
    expect(remainingYahooRefreshSlots(1)).toBe(11);
    expect(remainingYahooRefreshSlots(2)).toBe(10);
    expect(() => remainingYahooRefreshSlots(-1)).toThrow("non-negative integer");
  });

  it("fetches ^KLSE once, parses open prices, and reuses its six-hour cache", async () => {
    const { cache, values } = cacheFixture();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("%5EKLSE");
      return new Response(JSON.stringify(benchmarkPayload()), { status: 200 });
    });
    const first = await getBenchmarkDailyData("MYR", cache, fetcher as typeof fetch);
    expect(first.symbol).toBe("^KLSE");
    expect(first.candles).toHaveLength(2);
    expect(first.candles[0].open).toBe(1600);
    expect(first.candles[1].close).toBe(1608);
    expect(first.source).toBe("yahoo");
    const cacheKey = "market:yahoo:daily:v5:^KLSE:ttl21600";
    expect(values.has(cacheKey)).toBe(true);
    expect(cache.put).toHaveBeenCalledWith(cacheKey, expect.any(String), { expirationTtl: 21600 });

    const second = await getBenchmarkDailyData("MYR", cache, fetcher as typeof fetch);
    expect(second.source).toBe("cache");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("does not fabricate an open when Yahoo omits or invalidates it", async () => {
    const { cache } = cacheFixture();
    const payload = JSON.parse(JSON.stringify(benchmarkPayload())) as {
      chart: { result: Array<{ indicators: { quote: Array<{ open: Array<number | null> }> } }> };
    };
    payload.chart.result[0].indicators.quote[0].open = [null, 9999];
    const fetcher = vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));
    const result = await getBenchmarkDailyData("MYR", cache, fetcher as typeof fetch);
    expect(result.candles[0].open).toBeUndefined();
    expect(result.candles[1].open).toBeUndefined();
  });
});

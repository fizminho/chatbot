import { describe, expect, it } from "vitest";
import {
  getCachedYahooDailyData,
  persistYahooDailyDataForEvaluation,
  type YahooDailyData,
} from "../src/data/yahoo";
import type { KVNamespace } from "../src/types";

describe("Yahoo evaluation candle cache", () => {
  it("retains daily candles beyond the short-lived market cache", async () => {
    const values = new Map<string, string>();
    const writes: Array<{ key: string; expirationTtl?: number }> = [];
    const cache = {
      async get(key: string) { return values.get(key) ?? null; },
      async put(key: string, value: string, options?: { expirationTtl?: number }) {
        values.set(key, value);
        writes.push({ key, expirationTtl: options?.expirationTtl });
      },
    } as unknown as KVNamespace;
    const data: YahooDailyData = {
      symbol: "AAA", currency: "USD", exchangeTimezone: "UTC", exchangeName: "NMS",
      fullExchangeName: "Nasdaq", regularMarketPrice: 100, regularMarketTime: null,
      candles: [{ timestamp: 1764806400, date: "2025-12-04", open: 99, high: 102, low: 98, close: 100, volume: 1000 }],
      source: "yahoo", fetchedAt: "2025-12-05T00:00:00.000Z", splits: [],
    };

    await persistYahooDailyDataForEvaluation(data, cache);

    expect(writes).toEqual([{
      key: "market:yahoo:evaluation:v1:AAA",
      expirationTtl: 31536000,
    }]);
    expect(await getCachedYahooDailyData("AAA", cache)).toMatchObject({
      symbol: "AAA", source: "cache", candles: data.candles,
    });
  });

  it("prefers the fresher live cache when both copies exist", async () => {
    const values = new Map<string, string>();
    const live = {
      symbol: "AAA", currency: "USD", exchangeTimezone: "UTC", exchangeName: "NMS",
      fullExchangeName: "Nasdaq", regularMarketPrice: 101, regularMarketTime: null,
      candles: [{ timestamp: 1764892800, date: "2025-12-05", high: 103, low: 99, close: 101 }],
      source: "yahoo", fetchedAt: "2025-12-05T01:00:00.000Z", splits: [],
    };
    const retained = { ...live, regularMarketPrice: 100, fetchedAt: "2025-12-04T01:00:00.000Z" };
    values.set("market:yahoo:daily:v5:AAA", JSON.stringify(live));
    values.set("market:yahoo:evaluation:v1:AAA", JSON.stringify(retained));
    const cache = { async get(key: string) { return values.get(key) ?? null; } } as unknown as KVNamespace;

    expect(await getCachedYahooDailyData("AAA", cache)).toMatchObject({
      regularMarketPrice: 101, fetchedAt: "2025-12-05T01:00:00.000Z",
    });
  });
});

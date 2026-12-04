import { describe, expect, it, vi } from "vitest";
import { getYahooDailyData } from "../src/data/yahoo";
import type { KVNamespace } from "../src/types";

describe("Yahoo exchange metadata", () => {
  it("preserves exchange identity for market-specific tick handling", async () => {
    const values = new Map<string, string>();
    const cache: KVNamespace = {
      async get(key) { return values.get(key) ?? null; },
      async put(key, value) { values.set(key, value); },
    };
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      chart: { result: [{
        meta: {
          currency: "USD",
          exchangeTimezoneName: "America/New_York",
          exchangeName: "PNK",
          fullExchangeName: "OTC Markets",
        },
        timestamp: [1795996800],
        indicators: { quote: [{ high: [10.5], low: [9.5], close: [10] }] },
      }] },
    }), { status: 200 }));
    const data = await getYahooDailyData("TEST", cache, fetcher as typeof fetch);
    expect(data.exchangeName).toBe("PNK");
    expect(data.fullExchangeName).toBe("OTC Markets");
    expect([...values.keys()]).toEqual(["market:yahoo:daily:v5:TEST"]);
  });
});

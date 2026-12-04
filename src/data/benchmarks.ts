import type { Candle } from "../calc/indicators";
import { getYahooDailyData, yahooCandleDate, type YahooDailyData } from "./yahoo";
import type { KVNamespace } from "../types";

export const BENCHMARK_CACHE_TTL_SECONDS = 6 * 60 * 60;

export interface BenchmarkDailyData {
  symbol: string;
  asOf: string | null;
  candles: Candle[];
  source: YahooDailyData["source"];
  fetchedAt: string;
}

export function benchmarkSymbolForCurrency(currency: "USD" | "MYR"): string {
  return currency === "USD" ? "SPY" : "^KLSE";
}

/** Fetch one benchmark per currency; Yahoo data is cached independently for six hours. */
export async function getBenchmarkDailyData(
  currency: "USD" | "MYR",
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
): Promise<BenchmarkDailyData> {
  const symbol = benchmarkSymbolForCurrency(currency);
  const data = await getYahooDailyData(symbol, cache, fetcher, BENCHMARK_CACHE_TTL_SECONDS);
  const latest = data.candles[data.candles.length - 1];
  return {
    symbol,
    asOf: latest ? yahooCandleDate(latest.timestamp, data.exchangeTimezone) : null,
    candles: data.candles,
    source: data.source,
    fetchedAt: data.fetchedAt,
  };
}

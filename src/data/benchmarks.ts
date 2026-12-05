import { getYahooDailyData, yahooCandleDate, type YahooDailyData } from "./yahoo";
import type { KVNamespace } from "../types";

export const BENCHMARK_CACHE_TTL_SECONDS = 6 * 60 * 60;
export const MAX_YAHOO_SYMBOLS_PER_REPORT = 12;

export function remainingYahooRefreshSlots(benchmarkCount: number): number {
  if (!Number.isInteger(benchmarkCount) || benchmarkCount < 0) throw new Error("Benchmark count must be a non-negative integer.");
  return Math.max(0, MAX_YAHOO_SYMBOLS_PER_REPORT - benchmarkCount);
}

export interface BenchmarkDailyData {
  symbol: string;
  asOf: string | null;
  exchangeTimezone: string | null;
  candles: YahooDailyData["candles"];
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
    exchangeTimezone: data.exchangeTimezone,
    candles: data.candles,
    source: data.source,
    fetchedAt: data.fetchedAt,
  };
}

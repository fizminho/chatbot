import type { KVNamespace } from "../types";
import type { Candle } from "../calc/indicators";

export interface DatedCandle extends Candle { timestamp: number }
export interface YahooDailyData {
  symbol: string;
  currency: string | null;
  exchangeTimezone: string | null;
  exchangeName: string | null;
  fullExchangeName: string | null;
  regularMarketPrice: number | null;
  regularMarketTime: number | null;
  candles: DatedCandle[];
  source: "yahoo" | "cache";
  fetchedAt: string;
  splits: Array<{ date: string; ratio: number }>;
}

interface YahooChartResponse {
  chart?: {
    error?: { code?: string; description?: string } | null;
    result?: Array<{
      meta?: { currency?: string; exchangeTimezoneName?: string; exchangeName?: string; fullExchangeName?: string; regularMarketPrice?: number; regularMarketTime?: number };
      timestamp?: number[];
      indicators?: { quote?: Array<{ open?: Array<number|null>; high?: Array<number|null>; low?: Array<number|null>; close?: Array<number|null>; volume?: Array<number|null> }> };
      events?: { splits?: Record<string, { date?: number; numerator?: number; denominator?: number; splitRatio?: string }> };
    }> | null;
  };
}

const CACHE_TTL_SECONDS = 900;
const EVALUATION_CACHE_TTL_SECONDS = 31536000;
const MAX_CANDLES = 260;
export function yahooCandleDate(timestamp: number, exchangeTimezone: string | null): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: exchangeTimezone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp * 1000));
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}


function validSymbol(symbol: string): boolean {
  return /^[A-Z0-9.^=_-]{1,32}$/.test(symbol);
}


const evaluationCacheKey = (symbol: string) => `market:yahoo:evaluation:v1:${symbol}`;

function parseCachedDailyData(cached: string | null, symbol: string): YahooDailyData | null {
  if (!cached) return null;
  try {
    const parsed = JSON.parse(cached) as YahooDailyData;
    if (parsed.symbol !== symbol || !Array.isArray(parsed.candles) || !parsed.candles.length) return null;
    return { ...parsed, source: "cache" };
  } catch {
    return null;
  }
}

/** Read cached daily data, preferring the short-lived live cache before the retained evaluation copy. */
export async function getCachedYahooDailyData(
  rawSymbol: string,
  cache?: KVNamespace,
): Promise<YahooDailyData | null> {
  if (!cache) return null;
  const symbol = rawSymbol.trim().toUpperCase();
  if (!validSymbol(symbol)) return null;
  const live = await cache.get(`market:yahoo:daily:v5:${symbol}`);
  const liveData = parseCachedDailyData(live, symbol);
  if (liveData) return liveData;
  return parseCachedDailyData(await cache.get(evaluationCacheKey(symbol)), symbol);
}

/** Retain a validated daily series for deterministic outcome measurement for up to one year. */
export async function persistYahooDailyDataForEvaluation(
  data: YahooDailyData,
  cache?: KVNamespace,
): Promise<void> {
  const symbol = data.symbol.trim().toUpperCase();
  if (!cache || !validSymbol(symbol) || data.symbol !== symbol ||
      !Array.isArray(data.candles) || !data.candles.length) return;
  // This retained copy is for daily evaluation history, not intraday quote metadata.
  // Avoid a KV write when the market series is unchanged (for example, repeated FX refreshes).
  const key = evaluationCacheKey(symbol);
  const retained = await cache.get(key);
  if (retained) {
    try {
      const previous = JSON.parse(retained) as Partial<YahooDailyData>;
      const unchanged = previous.symbol === symbol &&
        previous.currency === data.currency &&
        previous.exchangeTimezone === data.exchangeTimezone &&
        previous.exchangeName === data.exchangeName &&
        previous.fullExchangeName === data.fullExchangeName &&
        JSON.stringify(previous.candles) === JSON.stringify(data.candles) &&
        JSON.stringify(previous.splits ?? []) === JSON.stringify(data.splits ?? []);
      if (unchanged) return;
    } catch {
      // Replace malformed retained data with the validated series.
    }
  }
  await cache.put(key, JSON.stringify({ ...data, source: "cache" }), {
    expirationTtl: EVALUATION_CACHE_TTL_SECONDS,
  });
}

export async function getYahooDailyData(
  rawSymbol: string,
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
  cacheTtlSeconds = CACHE_TTL_SECONDS,
): Promise<YahooDailyData> {
  if (!Number.isInteger(cacheTtlSeconds) || cacheTtlSeconds < 60 || cacheTtlSeconds > 86400) throw new Error("Invalid Yahoo cache TTL.");
  const symbol = rawSymbol.trim().toUpperCase();
  if (!validSymbol(symbol)) throw new Error("Invalid Yahoo Finance symbol.");
  const cacheVersion = cacheTtlSeconds === CACHE_TTL_SECONDS ? "v5" : "v4";
  const cacheKey = cacheTtlSeconds === CACHE_TTL_SECONDS
    ? `market:yahoo:daily:${cacheVersion}:${symbol}`
    : `market:yahoo:daily:${cacheVersion}:${symbol}:ttl${cacheTtlSeconds}`;
  if (cache) {
    const cached = await cache.get(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as YahooDailyData;
        if (parsed.symbol === symbol && Array.isArray(parsed.candles) && parsed.candles.length) {
          return { ...parsed, source: "cache" };
        }
      } catch {
        // Ignore malformed cache entries and refresh from Yahoo.
      }
    }
  }

  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
  url.searchParams.set("range", "1y");
  url.searchParams.set("interval", "1d");
  url.searchParams.set("events", "div,splits");
  const response = await fetcher(url.toString(), {
    headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 SembangPortfolio/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Yahoo Finance returned HTTP ${response.status}.`);
  const payload = await response.json() as YahooChartResponse;
  const result = payload.chart?.result?.[0];
  if (payload.chart?.error || !result) {
    throw new Error(payload.chart?.error?.description || `No Yahoo Finance data found for ${symbol}.`);
  }
  const timestamps = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0];
  if (!quote?.high || !quote.low || !quote.close) throw new Error(`Yahoo Finance returned incomplete OHLC data for ${symbol}.`);

  const candles: DatedCandle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const open = quote.open?.[i] ?? undefined, high = quote.high[i], low = quote.low[i], close = quote.close[i], volume = quote.volume?.[i] ?? undefined;
    if (high === null || low === null || close === null ||
        !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close) ||
        high <= 0 || low <= 0 || close <= 0 || high < low) continue;
    candles.push({ timestamp: timestamps[i], date: yahooCandleDate(timestamps[i], result.meta?.exchangeTimezoneName ?? null), high, low, close, ...(typeof open === "number" && Number.isFinite(open) && open > 0 && open >= low && open <= high ? { open } : {}), ...(typeof volume === "number" && Number.isFinite(volume) && volume >= 0 ? { volume } : {}) });
  }
  const limited = candles.slice(-MAX_CANDLES);
  if (!limited.length) throw new Error(`Yahoo Finance returned no usable daily candles for ${symbol}.`);

  const data: YahooDailyData = {
    symbol,
    currency: result.meta?.currency ?? null,
    exchangeTimezone: result.meta?.exchangeTimezoneName ?? null,
    exchangeName: result.meta?.exchangeName ?? null,
    fullExchangeName: result.meta?.fullExchangeName ?? null,
    regularMarketPrice: Number.isFinite(result.meta?.regularMarketPrice) ? result.meta!.regularMarketPrice! : null,
    regularMarketTime: Number.isFinite(result.meta?.regularMarketTime) ? result.meta!.regularMarketTime! : null,
    candles: limited,
    source: "yahoo",
    fetchedAt: new Date().toISOString(),
    splits: Object.values(result.events?.splits ?? {}).flatMap(event => {
      const ratio = event.numerator && event.denominator ? event.numerator / event.denominator
        : event.splitRatio ? Number(event.splitRatio.split(":")[0]) / Number(event.splitRatio.split(":")[1]) : NaN;
      return Number.isFinite(event.date) && Number.isFinite(ratio) && ratio > 0
        ? [{ date: yahooCandleDate(event.date!, result.meta?.exchangeTimezoneName ?? null), ratio }] : [];
    }).sort((a, b) => a.date.localeCompare(b.date)),
  };
  if (cache) await cache.put(cacheKey, JSON.stringify(data), { expirationTtl: cacheTtlSeconds });
  return data;
}

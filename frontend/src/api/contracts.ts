import type { ComputedReport } from "../../../src/calc/report";
import type { PortfolioNewsContext } from "../../../src/news/context";

/**
 * Frontend-facing read contracts captured from the existing Worker handlers.
 * These are type-only descriptions: they do not transform or rename API data.
 */

export interface ApiError {
  error: string;
  message?: string;
  reason?: string;
  retryAfterMinutes?: number | null;
}

export interface DashboardResponse {
  generatedAt: string;
  report: ComputedReport;
  fx: {
    rate: number;
    asOf: string;
    source: "yahoo" | "cache";
    combinedMyr: number | null;
  } | null;
}

export interface NewsResponse {
  generatedAt: string;
  news: PortfolioNewsContext;
}

export interface HoldingAnalysisRecord {
  id: string;
  ticker: string;
  createdAt: string;
  provider: string;
  model: string;
  promptVersion: string | null;
  reportGeneratedAt: string;
  newsRetrievedAt: string;
  newsSnapshot: PortfolioNewsContext | null;
  decision: unknown;
  text: string;
}

export interface HoldingAnalysesResponse {
  ticker: string;
  analyses: HoldingAnalysisRecord[];
}

export interface CreateHoldingAnalysisResponse {
  analysis: HoldingAnalysisRecord;
}

/** Parse an error payload without assuming every endpoint returns the same fields. */
export function isApiError(value: unknown): value is ApiError {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  return typeof (value as { error?: unknown }).error === "string";
}


export interface ActivityTransaction {
  id: number;
  ticker: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  fee: number;
  ts: string;
  currency: "USD" | "MYR" | null;
  usd_myr_rate: number | null;
}

export interface ActivityResponse {
  transactions: ActivityTransaction[];
  nextCursor: number | null;
}

export interface TradeMutationResponse {
  message: string;
  ticker: string;
  side: "buy" | "sell";
}

export interface TradeFeeEstimateResponse {
  ticker: string;
  side: "buy" | "sell";
  currency: "USD" | "MYR";
  estimate: import("../../../src/calc/fees").FeeEstimate | null;
  wallets: { USD: number; MYR: number };
  combinedMyr: number | null;
  buyingPower: number | null;
  usdMyrRate: number | null;
  fxAsOf: string | null;
  buyingPowerCurrency: "USD" | "MYR";
}

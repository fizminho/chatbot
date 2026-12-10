import type { HoldingAnalysesResponse, HoldingAnalysisRecord, NewsResponse } from "./contracts";
import type { PortfolioNewsContext } from "../../../src/news/context";
import { isApiError } from "./contracts";
async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json", ...(init?.headers ?? {}) }, ...init });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Research data could not be loaded.");
  return payload as T;
}
export interface PositionChartResponse {
  ticker: string; name: string; yahooSymbol: string; currency: "USD" | "MYR"; source: string; asOf: string | null;
  candles: Array<{ date: string; timestamp: number; high: number; low: number; close: number }>;
  levels: { averageCost: number; latestClose: number | null; stopLoss: number | null; technicalStop: number | null; takeProfit1: number | null; takeProfit2: number | null };
  indicators: { rsi14: number | null; atr14: number | null; atrPct: number | null; signal: { label: string } };
  management: { status: string; title: string; action: string };
  evidence?: { score: number; confidence: string };
}
export async function loadPositionChart(ticker: string, signal?: AbortSignal) {
  return requestJson<PositionChartResponse>("/api/positions/" + encodeURIComponent(ticker) + "/chart", { signal });
}
export async function loadPositionNews(ticker: string, refresh = false, signal?: AbortSignal): Promise<PortfolioNewsContext> {
  const params = new URLSearchParams({ ticker }); if (refresh) params.set("refresh", "1");
  return (await requestJson<NewsResponse>("/api/news?" + params.toString(), { signal })).news;
}
export async function loadHoldingAnalyses(ticker: string, signal?: AbortSignal) {
  return requestJson<HoldingAnalysesResponse>("/api/positions/" + encodeURIComponent(ticker) + "/analyses", { signal });
}
export async function createHoldingAnalysis(ticker: string) {
  return (await requestJson<{ analysis: HoldingAnalysisRecord }>("/api/positions/" + encodeURIComponent(ticker) + "/analyse", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshNews: true }),
  })).analysis;
}
export interface LoserCandidate {
  ticker: string; name: string; price: number | null; changePercent: number | null; volume: number | null; tradedValue: number | null;
  avgDailyTradedValue20d?: number | null; liquidityStatus?: string; yahooSymbol?: string | null;
  analysisResult?: { status: string; verdict?: string } | null;
  losersV2?: { plan?: { losersVerdict?: string; trigger?: number | null; stopLoss?: number | null; target?: number | null; riskReward?: number | null; reasons?: string[] }; drop?: { dropCause?: string | null }; trend?: { trendContext?: string | null; stabilisationCount?: number; requiredStabilisationCount?: number }; news?: { status?: string } } | null;
}
export interface LoserMarket {
  market: "US" | "MY"; source: string; fetchedAt: string; asOf?: string | null; candidates: LoserCandidate[];
  error?: string | null; v1AnalysisAt?: string | null; processing?: { providerCandidates?: number; eligibleCandidates?: number; assessedCandidates?: number; potentialSetups?: number };
}
export async function loadLosers(market: "US" | "MY", refresh: "0" | "1" | "assessments" = "0", signal?: AbortSignal) {
  return requestJson<{ markets: LoserMarket[] }>("/api/opportunities/losers?market=" + market + "&refresh=" + refresh, { signal });
}
export async function analyseOpportunity(input: { ticker: string; assetType: "equity" | "etf"; currency: "USD" | "MYR"; volatilityClass: "auto" | "low" | "normal" | "high"; quantity: number | null; spend: number | null }) {
  return requestJson<Record<string, any>>("/api/opportunities/analyse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}

export interface LoserQueueStatus {
  status: string; checkedAt: string; mode: string; policyVersion: string;
  queue: { tableExists: boolean; total: number; pending: number; eligiblePending: number; processed: number; rejected: number; exhaustedPending: number; maxAttempts: number; oldestPendingAt: string | null; nextRetryAt: string | null };
  markets: Partial<Record<"US" | "MY", { sessionDate: string; total: number; processed: number; rejected: number; ready: number; deferred: number; pending: number; olderPending: number; totalPending: number; lastQueueChangeAt: string | null }>>;
  heartbeat: { status?: string; startedAt?: string | null; completedAt?: string | null } | null;
  note: string;
}
export async function loadLoserQueueStatus(signal?: AbortSignal) {
  return requestJson<LoserQueueStatus>("/api/opportunities/losers/queue-status", { signal });
}
export async function runLoserResearchBatch(market: "US" | "MY", maxCandidates = 2) {
  return requestJson<{ baselineQueueClaimed?: number; baselineQueueProcessed?: number; baselineQueueRejected?: number; baselineQueueDeferred?: number; queueRemaining?: number; baselineQueueErrors?: number }>("/api/opportunities/losers/run-research", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ market, maxCandidates }),
  });
}

export async function planLoserBasket(input: { totalBudget: number; budgetCurrency: "USD" | "MYR"; maxNames: number; perNameCapPct: number; tickers: Array<{ market: "US" | "MY"; ticker: string }> }) {
  return requestJson<Record<string, any>>("/api/opportunities/losers/plan", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
}


export async function loadLoserEvaluation(signal?: AbortSignal) {
  return requestJson<Record<string, any>>("/api/opportunities/losers/evaluation", { signal });
}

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


export interface CashMovement {
  id: number;
  currency: "USD" | "MYR";
  movement_type: "opening_balance" | "deposit" | "withdrawal" | "dividend" | "interest" | "fee" | "adjustment";
  amount: number;
  description: string;
  reference_ticker: string | null;
  ts: string;
}
export interface CashMovementsResponse {
  movements: CashMovement[];
  balances: { currency: "USD" | "MYR"; balance: number }[];
  wallets: { USD: number; MYR: number };
  combinedMyr: number | null;
  usdMyrRate: number | null;
  fxAsOf: string | null;
  nextCursor: number | null;
}
export interface CashMovementInput {
  currency: "USD" | "MYR";
  type: "deposit" | "withdrawal" | "dividend" | "interest" | "fee" | "adjustment";
  amount: number;
  description: string;
  ticker?: string;
  grossAmount?: number;
  taxAmount?: number;
  shares?: number;
  perShare?: number;
  exDate?: string;
  payDate?: string;
}
export interface CashMovementMutationResponse {
  message: string;
  currency: "USD" | "MYR";
  amount: number;
  ticker?: string;
  netDividend?: number;
  payDate?: string;
}
export interface PortfolioHistoryPoint {
  snapshotDate: string;
  recordedAt: string;
  totalValue: number | null;
  investedValue: number;
  cashBalance: number;
  netExternalFlow: number;
  positionCount: number;
  pricedPositions: number;
  unpricedPositions: number;
  completeness: "complete" | "incomplete" | "manual_data";
  cumulativeExternalFlow: number | null;
  changeExcludingExternalFlows: number | null;
}
export interface PortfolioHistoryResponse {
  currency: "USD" | "MYR";
  points: PortfolioHistoryPoint[];
  baselineDate: string | null;
  summary: {
    latestValue: number | null;
    latestDate: string;
    netExternalFlowSinceBaseline: number | null;
    changeExcludingExternalFlows: number | null;
    completeness: "complete" | "incomplete" | "manual_data";
  } | null;
  performance: {
    twr: { status: string; annualizedReturnPct: number | null; totalReturnPct: number | null; observationCount: number; startDate: string | null; endDate: string | null };
    xirr: { status: string; annualizedReturnPct: number | null; totalReturnPct: number | null; observationCount: number; startDate: string | null; endDate: string | null };
  };
}
export interface DecisionOutcomeMetricRow {
  policyVersion: string;
  horizonDays: 5 | 20 | 60;
  sampleCount: number;
  latestDecisionDate: string | null;
  latestResolvedAt: string | null;
  avgForwardReturnPct: number | null;
  avgMaePct: number | null;
  avgMfePct: number | null;
  stopHitRatePct: number | null;
  tp1HitRatePct: number | null;
  tp2HitRatePct: number | null;
}
export interface DecisionOutcomesEvaluationResponse {
  status: "available" | "unavailable";
  workerVersion: string;
  checkedAt: string;
  mode: string;
  policyVersion: string;
  measurementOnly: boolean;
  horizons: Array<Record<string, unknown>>;
  byPolicyVersion: DecisionOutcomeMetricRow[];
  pairedDecisions: {
    pairedCount: number;
    sameActionCount: number;
    changedActionCount: number;
    changedActionPct: number | null;
  };
  actionFlipRates: Array<{
    policyVersion: string;
    snapshotCount: number;
    transitionCount: number;
    flipCount: number;
    flipRatePct: number | null;
  }>;
  performance: {
    minimumSample: number;
    unresolvedByHorizon: Array<{ horizonDays: number; journalRows: number; resolvedRows: number; unresolvedRows: number }>;
    buckets: Array<Record<string, unknown>>;
    defensiveActions: Array<Record<string, unknown>>;
    loserBaseline: Array<Record<string, unknown>>;
    notes: string[];
  };
  note: string;
}

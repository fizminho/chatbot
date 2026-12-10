import { isApiError } from "./contracts";
export interface HistoricalResearchResponse {
  status: "available" | "partial" | "unavailable";
  fromDate: string; toDate: string; requestedTickerCount: number; successfulTickerCount: number; failedTickerCount: number;
  totalSnapshotsEvaluated: number; legacySignalSnapshots: number; v2ScoreSnapshots: number; minimumSampleCount: number;
  groups: Array<{ basis: "legacy_technical_signal" | "v2_research_score"; bucket: string; horizons: Array<{
    horizonDays: 5 | 20 | 60; sampleCount: number; status: string; averageForwardReturnPct: number | null;
    averageMaePct: number | null; averageMfePct: number | null; completedObservations: number; pendingObservations: number;
    distinctTickerCount: number; distinctDateCount: number;
  }> }>;
  tickers: Array<{ ticker: string; yahooSymbol: string; source: "yahoo" | "cache" | null; historyFrom: string | null; historyTo: string | null; status: string; snapshotsEvaluated: number; legacySignalSnapshots: number; v2ScoreSnapshots: number; error?: string }>;
  notes: string[];
}
export async function runHistoricalResearch(input: { market: "US" | "MY"; fromDate: string; toDate: string; tickers: string[] }): Promise<HistoricalResearchResponse> {
  const response = await fetch("/api/research/historical-universe", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Historical research is unavailable.");
  return payload as HistoricalResearchResponse;
}

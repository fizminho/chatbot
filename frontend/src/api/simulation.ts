import type { HistoricalSimulationResult } from "../../../src/calc/historical-simulation";
import type { HistoricalTechnicalTimeline } from "../../../src/calc/historical-technical-replay";
import type { HistoricalSignalResearch } from "../../../src/calc/historical-signal-research";
import { isApiError } from "./contracts";

/**
 * Write-free research contract for `POST /api/simulations/historical`, captured
 * from the existing Worker handler in `src/routes/research.ts`. The response is
 * the Worker's own simulation result plus replay context; nothing is recomputed
 * in the browser.
 */
export interface HistoricalSimulationResponse extends HistoricalSimulationResult {
  technicalTimeline: HistoricalTechnicalTimeline;
  researchReplay: HistoricalSignalResearch;
  yahooSymbol: string;
  exchangeName: string | null;
  source: "yahoo" | "cache";
  historyRange: { from: string | null; to: string | null };
  limitations: string[];
}

export async function runHistoricalSimulation(input: {
  market: "US" | "MY";
  ticker: string;
  entryDate: string;
  exitDate: string;
  quantity: number;
}): Promise<HistoricalSimulationResponse> {
  const response = await fetch("/api/simulations/historical", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Historical simulation unavailable.");
  }
  if (!payload || typeof payload !== "object" || !("ticker" in payload) || !("tradingSessions" in payload) ||
      !Array.isArray((payload as { limitations?: unknown }).limitations)) {
    throw new Error("Historical simulation did not match the expected API contract.");
  }
  return payload as HistoricalSimulationResponse;
}

import type { DecisionOutcomesEvaluationResponse, PortfolioHistoryResponse } from "./contracts";
import { isApiError } from "./contracts";

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { method: "GET", credentials: "same-origin", headers: { Accept: "application/json" }, cache: "no-store", signal });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Performance data could not be loaded.");
  return payload as T;
}
export function loadPortfolioHistory(currency: "USD" | "MYR", signal?: AbortSignal): Promise<PortfolioHistoryResponse> {
  return get("/api/portfolio-history?" + new URLSearchParams({ currency, limit: "180" }), signal);
}
export function loadDecisionOutcomes(signal?: AbortSignal): Promise<DecisionOutcomesEvaluationResponse> {
  return get("/api/decision-outcomes/evaluation?horizon=20", signal);
}

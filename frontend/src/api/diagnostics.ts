import { isApiError } from "./contracts";

export interface DiagnosticsResponse {
  status: "ready" | "incomplete" | "unavailable";
  workerVersion: string;
  checkedAt?: string;
  deployment: { versionId: string; versionTag?: string; createdAt?: string } | null;
  database?: { ready: boolean; tables: Array<{ table: string; ready: boolean; missingTable: boolean; missingColumns: string[] }> };
  error?: string;
}
export interface DecisionReadinessResponse {
  status: string; workerVersion: string; mode: string; policyVersion: string; measurementOnly: boolean;
  [key: string]: unknown;
}
export interface DecisionTriggersResponse {
  status: string; checkedAt: string;
  triggeredSinceLastLook: Array<Record<string, unknown>>;
  active: Array<Record<string, unknown>>;
  recent: Array<Record<string, unknown>>;
  note: string;
}
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) }, ...init });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Diagnostics request failed.");
  return payload as T;
}
export const loadDiagnostics = (signal?: AbortSignal) => request<DiagnosticsResponse>("/api/diagnostics", { signal });
export const loadDecisionReadiness = (signal?: AbortSignal) => request<DecisionReadinessResponse>("/api/decision-outcomes/readiness", { signal });
export const loadDecisionTriggers = (signal?: AbortSignal) => request<DecisionTriggersResponse>("/api/decision-triggers", { signal });
export const acknowledgeDecisionTriggers = () => request<{ status: string; acknowledged: number; seenAt: string }>("/api/decision-triggers/ack", { method: "POST", body: "{}" });
export const runDecisionBackfill = () => request<Record<string, unknown>>("/api/decision-outcomes/backfill", { method: "POST", body: "{}" });

import type { CashMovementInput, CashMovementMutationResponse, CashMovementsResponse } from "./contracts";
import { isApiError } from "./contracts";

async function request<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  const response = await fetch(url, { ...init, credentials: "same-origin", headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) } });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : fallback);
  return payload as T;
}
export function loadCashMovements(before?: number | null, signal?: AbortSignal): Promise<CashMovementsResponse> {
  const params = new URLSearchParams({ limit: "50" });
  if (before) params.set("before", String(before));
  return request("/api/cash-movements?" + params.toString(), { method: "GET", signal }, "Cash movements could not be loaded.");
}
export function createCashMovement(input: CashMovementInput): Promise<CashMovementMutationResponse> {
  return request("/api/cash-movements", {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify(input),
  }, "Cash movement could not be recorded.");
}

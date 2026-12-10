import type { ActivityResponse } from "./contracts";
import { isApiError } from "./contracts";

export async function loadActivity(ticker?: string, signal?: AbortSignal, before?: number | null): Promise<ActivityResponse> {
  const params = new URLSearchParams({ limit: "50" });
  if (ticker) params.set("ticker", ticker);
  if (before) params.set("before", String(before));
  const response = await fetch("/api/activity?" + params.toString(), {
    method: "GET", credentials: "same-origin", headers: { Accept: "application/json" }, signal,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Transaction history could not be loaded.");
  if (!payload || typeof payload !== "object" || !("transactions" in payload) || !("nextCursor" in payload)) {
    throw new Error("Transaction history did not match the expected API contract.");
  }
  return payload as ActivityResponse;
}

import type { DashboardResponse } from "./contracts";
import { isApiError } from "./contracts";

export async function loadDashboard(signal?: AbortSignal): Promise<DashboardResponse> {
  const response = await fetch("/api/dashboard", {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    signal,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isApiError(payload)
      ? payload.message ?? payload.error
      : "The dashboard could not be loaded.";
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object" ||
      !("report" in payload) || !("generatedAt" in payload) || !("fx" in payload)) {
    throw new Error("The dashboard response did not match the expected API contract.");
  }
  return payload as DashboardResponse;
}

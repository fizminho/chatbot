import { isApiError } from "./contracts";
export interface ImportPosition { ticker: string; name: string; assetType: "equity" | "etf" | "mmf"; currency: "USD" | "MYR"; yahooSymbol?: string; volClass: "low" | "normal" | "high" }
export interface ImportPreview { valid: boolean; rows: ImportPosition[]; conflicts: string[]; createdCount: number; errors: string[] }
export interface RestorePreview { valid: boolean; counts: Record<string, number>; current: Record<string, number>; exportedAt: string | null; confirmation: string; warning: string }
async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) }, ...init });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isApiError(payload) ? payload.message ?? payload.error : "Portfolio data request failed.";
    const details = payload && typeof payload === "object" && "errors" in payload && Array.isArray((payload as { errors: unknown }).errors) ? (payload as { errors: string[] }).errors.join(" ") : "";
    throw new Error([message, details].filter(Boolean).join(" "));
  }
  return payload as T;
}
export async function exportPortfolioBackup(): Promise<Blob> {
  const response = await fetch("/api/export", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
  if (!response.ok) { const payload = await response.json().catch(() => null); throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Backup export failed."); }
  return response.blob();
}
export const previewImport = (positions: ImportPosition[]) => jsonRequest<ImportPreview>("/api/import/preview", { method: "POST", body: JSON.stringify({ positions }) });
export const confirmImport = (positions: ImportPosition[]) => jsonRequest<{ imported: number; tickers: string[]; message: string }>("/api/import/confirm", { method: "POST", body: JSON.stringify({ positions }) });
export const previewRestore = (backup: unknown) => jsonRequest<RestorePreview>("/api/restore/preview", { method: "POST", body: JSON.stringify({ backup }) });
export const confirmRestore = (backup: unknown, confirmation: string) => jsonRequest<{ restored: boolean; counts: Record<string, number>; message: string }>("/api/restore/confirm", { method: "POST", body: JSON.stringify({ backup, confirmation }) });

import type { PortfolioNewsContext } from "../../../src/news/context";
import { isApiError } from "./contracts";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  ts?: string;
}
export interface ChatResponse {
  reply: string;
  session_id: string;
  meta: { source: string; as_of: string };
}
async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
    ...init,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isApiError(payload) ? payload.message ?? payload.error : "The request could not be completed.";
    throw new Error(message);
  }
  return payload as T;
}
export async function loadChatHistory(sessionId: string, signal?: AbortSignal) {
  return requestJson<{ messages: ChatMessage[] }>("/api/history?session_id=" + encodeURIComponent(sessionId), { signal });
}
export async function sendChatMessage(message: string, sessionId: string) {
  return requestJson<ChatResponse>("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
}
export async function loadPortfolioNews(refresh = false, signal?: AbortSignal) {
  return (await requestJson<{ generatedAt: string; news: PortfolioNewsContext }>(
    "/api/news" + (refresh ? "?refresh=1" : ""),
    { signal },
  ));
}

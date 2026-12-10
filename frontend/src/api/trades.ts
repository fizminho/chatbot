import type { TradeFeeEstimateResponse, TradeMutationResponse } from "./contracts";
import { isApiError } from "./contracts";

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

export async function estimateTradeFees(input: {
  ticker: string; side: "buy" | "sell"; quantity: number; price: number;
}, signal?: AbortSignal): Promise<TradeFeeEstimateResponse> {
  const response = await fetch("/api/fees/estimate", {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(input), signal,
  });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Fee estimate unavailable.");
  if (!payload || typeof payload !== "object" || !("estimate" in payload) || !("buyingPower" in payload) || !("wallets" in payload)) {
    throw new Error("Fee estimate did not match the expected API contract.");
  }
  return payload as TradeFeeEstimateResponse;
}

export async function submitTrade(input: {
  ticker: string; side: "buy" | "sell"; quantity: number; price: number; fee: number;
}): Promise<TradeMutationResponse> {
  const response = await fetch("/api/positions/" + encodeURIComponent(input.ticker) + "/trades", {
    method: "POST", credentials: "same-origin",
    headers: {
      "Content-Type": "application/json", Accept: "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({ side: input.side, quantity: input.quantity, price: input.price, fee: input.fee }),
  });
  const payload = await readJson(response);
  if (!response.ok) throw new Error(isApiError(payload) ? payload.message ?? payload.error : "Trade could not be recorded.");
  if (!payload || typeof payload !== "object" || !("ticker" in payload) || !("side" in payload) || !("message" in payload)) {
    throw new Error("Trade response did not match the expected API contract.");
  }
  return payload as TradeMutationResponse;
}

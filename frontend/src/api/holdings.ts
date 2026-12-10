import { isApiError } from "./contracts";

/**
 * Write contracts for holding management, captured from the existing Worker
 * handlers in `src/routes/portfolio.ts`. Field names and error payloads are the
 * handler's own; nothing is renamed or defaulted here.
 */

export interface CreateHoldingInput {
  ticker: string;
  name: string;
  assetType: "equity" | "etf" | "mmf";
  currency: "USD" | "MYR";
  yahooSymbol?: string;
}

export interface UpdateHoldingMetadataInput {
  name?: string;
  yahooSymbol?: string | null;
  volClass?: "low" | "normal" | "high";
}

export interface HoldingMutationResponse {
  message: string;
  ticker: string;
}

export interface DeleteHoldingResponse {
  deleted: true;
  ticker: string;
  message: string;
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

function failureMessage(payload: unknown, fallback: string): string {
  return isApiError(payload) ? payload.message ?? payload.error : fallback;
}

async function mutate(
  path: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body: unknown,
): Promise<unknown> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw new Error(failureMessage(payload, "The portfolio change could not be saved."));
  }
  return payload;
}

export async function createHolding(input: CreateHoldingInput): Promise<HoldingMutationResponse> {
  const payload = await mutate("/api/positions", "POST", input);
  if (!payload || typeof payload !== "object" || !("ticker" in payload) || !("message" in payload)) {
    throw new Error("The created holding response did not match the expected API contract.");
  }
  return payload as HoldingMutationResponse;
}

export async function updateHoldingMetadata(
  ticker: string,
  input: UpdateHoldingMetadataInput,
): Promise<HoldingMutationResponse> {
  const payload = await mutate("/api/positions/" + encodeURIComponent(ticker), "PATCH", input);
  if (!payload || typeof payload !== "object" || !("ticker" in payload) || !("message" in payload)) {
    throw new Error("The holding update response did not match the expected API contract.");
  }
  return payload as HoldingMutationResponse;
}

export async function updateHoldingNav(ticker: string, price: number): Promise<HoldingMutationResponse> {
  const payload = await mutate("/api/positions/" + encodeURIComponent(ticker) + "/nav", "PUT", { price });
  if (!payload || typeof payload !== "object" || !("ticker" in payload) || !("message" in payload)) {
    throw new Error("The NAV update response did not match the expected API contract.");
  }
  return payload as HoldingMutationResponse;
}

export async function deleteHolding(ticker: string): Promise<DeleteHoldingResponse> {
  const payload = await mutate("/api/positions/" + encodeURIComponent(ticker), "DELETE", {
    confirmation: "DELETE HOLDING",
  });
  if (!payload || typeof payload !== "object" || (payload as { deleted?: unknown }).deleted !== true) {
    throw new Error("The holding deletion response did not match the expected API contract.");
  }
  return payload as DeleteHoldingResponse;
}

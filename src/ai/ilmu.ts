import type { ComputedReport } from "../calc/report";
import type { PortfolioNewsContext } from "../news/context";
import type { NewsAwarePortfolioDecision } from "../calc/news-assessment";
import type { ReportPositionScenarioContext } from "../calc/position-scenarios";
import type { D1Database } from "../types";
import { PORTFOLIO_SYSTEM_INSTRUCTION, PORTFOLIO_STRUCTURED_OUTPUT_INSTRUCTION } from "./prompt";
import type { AiContextPayload } from "./context";
import { parseAndResolveStructuredAiOutput } from "./structured-output";
import { validateAiText, type AiOutputValidationMode } from "./validation";

export type IlmuTask = "portfolio_analysis" | "summary" | "classification" | "coding";
export type IlmuFailureReason = "unconfigured" | "insufficient_credit" | "model_unavailable" | "rate_limited" | "provider_error" | "invalid_response" | "budget_limit" | "timeout";
export interface IlmuAdviceResult {
  ok: boolean;
  text: string | null;
  model?: string;
  reason?: IlmuFailureReason;
  attemptedModels?: string[];
  providerStatus?: number;
  providerCode?: string;
  providerMessage?: string;
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
  estimatedCostRm?: number;
  fallbackReason?: string;
}
type AdviceOptions = {
  task?: IlmuTask;
  newsContext?: PortfolioNewsContext;
  newsDecision?: NewsAwarePortfolioDecision;
  positionScenarios?: ReportPositionScenarioContext[];
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  budgetRm?: number;
  maxRequestCostRm?: number;
  timeoutMs?: number;
  validationMode?: AiOutputValidationMode;
  aiContext?: AiContextPayload;
  outputFormat?: "legacy" | "structured";
  systemInstruction?: string;
  rawPayload?: unknown;
  maxOutputTokens?: number;
};
type ModelRate = { input: number; cached: number; output: number };
const RATES: Record<string, ModelRate> = {
  "ilmu-v3.1": { input: 4, cached: 0.4, output: 16 },
  "ilmu-mini-v3.3": { input: 0.2, cached: 0.02, output: 1.2 },
  "ilmu-glm-5.3-flash": { input: 0.55, cached: 0.1, output: 1.85 },
};
const TASK_MODELS: Record<IlmuTask, string> = {
  portfolio_analysis: "ilmu-v3.1",
  summary: "ilmu-mini-v3.3",
  classification: "ilmu-mini-v3.3",
  coding: "ilmu-glm-5.3-flash",
};
const FREE_PLAN_MODELS = ["nemo-super", "ilmu-nemo-nano"];
const MAX_OUTPUT_TOKENS = 2400;
const API_URL = "https://api.ilmu.ai/v1/chat/completions";

function estimateCost(model: string, inputTokens: number, outputTokens: number, cachedTokens = 0): number {
  const rate = RATES[model];
  if (!rate) return 0;
  const cached = Math.min(inputTokens, Math.max(0, cachedTokens));
  return ((inputTokens - cached) * rate.input + cached * rate.cached + outputTokens * rate.output) / 1_000_000;
}
function parseError(body: string): { message: string; code: string } {
  try {
    const root = JSON.parse(body) as { error?: { message?: string; code?: string; type?: string } };
    return { message: String(root.error?.message ?? "ILMU request failed").slice(0, 240), code: String(root.error?.code ?? root.error?.type ?? "") };
  } catch {
    return { message: body.replace(/\s+/g, " ").slice(0, 240) || "ILMU request failed", code: "" };
  }
}
function isInsufficientCredit(status: number, headerCode: string, bodyCode: string, message: string): boolean {
  const code = (headerCode + " " + bodyCode).toLowerCase();
  return status === 402 || code.includes("billing.no_allocation") ||
    code.includes("billing.token_quota_exhausted") ||
    (status === 429 && /insufficient_quota|billing|credit|balance exhausted|quota exhausted/i.test(message));
}
function responseText(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = root.choices?.[0]?.message?.content;
  if (typeof content === "string" && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const text = content.filter(item => item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string")
      .map(item => String((item as { text: string }).text)).join("\n").trim();
    return text || null;
  }
  return null;
}
async function reserveBudget(db: D1Database, id: string, model: string, task: IlmuTask, reserveRm: number, budgetRm: number): Promise<boolean> {
  const result = await db.prepare(
    "INSERT INTO ai_provider_usage (id,provider,model,task_type,prompt_tokens,completion_tokens,cached_tokens,estimated_cost_rm,status,fallback_reason,created_at) " +
    "SELECT ?, 'ilmu', ?, ?, 0, 0, 0, ?, 'reserved', NULL, ? " +
    "WHERE COALESCE((SELECT SUM(estimated_cost_rm) FROM ai_provider_usage WHERE provider='ilmu' AND status IN ('reserved','success','failed')),0) + ? <= ?"
  ).bind(id, model, task, reserveRm, new Date().toISOString(), reserveRm, budgetRm).run();
  return (result.meta?.changes ?? 0) === 1;
}
async function settleUsage(db: D1Database, id: string, values: { status: "success" | "failed"; promptTokens?: number; completionTokens?: number; cachedTokens?: number; costRm?: number; fallbackReason?: string }): Promise<void> {
  await db.prepare("UPDATE ai_provider_usage SET status=?,prompt_tokens=?,completion_tokens=?,cached_tokens=?,estimated_cost_rm=?,fallback_reason=? WHERE id=?")
    .bind(values.status, values.promptTokens ?? 0, values.completionTokens ?? 0, values.cachedTokens ?? 0, values.costRm ?? 0, values.fallbackReason ?? null, id).run();
}
function tokenUsage(data: unknown): { prompt: number; completion: number; cached: number } {
  const usage = data && typeof data === "object" ? (data as { usage?: Record<string, unknown> }).usage : undefined;
  const details = usage?.prompt_tokens_details as Record<string, unknown> | undefined;
  return {
    prompt: Number(usage?.prompt_tokens ?? 0) || 0,
    completion: Number(usage?.completion_tokens ?? 0) || 0,
    cached: Number(details?.cached_tokens ?? 0) || 0,
  };
}

/** ILMU first. Paid model calls are reserved against the RM budget before the request. */
export async function generateIlmuPortfolioAdvice(
  question: string,
  report: ComputedReport,
  apiKey: string | undefined,
  db: D1Database,
  fetcher: typeof fetch = fetch,
  options: AdviceOptions = {},
): Promise<IlmuAdviceResult> {
  if (!apiKey?.trim()) return { ok: false, text: null, reason: "unconfigured" };
  const task = options.task ?? "portfolio_analysis";
  const payload = JSON.stringify(options.rawPayload ?? {
    user_question: question,
    question_route: options.aiContext?.route ?? null,
    context_scope: options.aiContext?.scope ?? "portfolio",
    what_changed: options.aiContext?.whatChanged ?? [],
    context_limitations: options.aiContext?.limitations ?? [],
    conversation_context: (options.conversationHistory ?? []).slice(-4).map(item => ({ role: item.role, content: item.content.slice(0, 1200) })),
    computed_portfolio_report: options.aiContext?.report ?? report,
    news_context: options.aiContext?.newsContext ?? options.newsContext ?? null,
    deterministic_news_decision: options.aiContext?.newsDecision ?? options.newsDecision ?? null,
    deterministic_position_scenarios: options.aiContext?.positionScenarios ?? options.positionScenarios ?? null,
  });
  if (payload.length > 180_000) return { ok: false, text: null, reason: "invalid_response", providerMessage: "Portfolio context exceeds the supported request size." };

  const paidModel = TASK_MODELS[task];
  const budgetRm = Math.max(0, options.budgetRm ?? 20);
  const maxRequestCostRm = Math.max(0, options.maxRequestCostRm ?? 0.35);
  // Character-based estimate is deliberately conservative; reserve before calling a paid model.
  const estimatedInputTokens = Math.ceil(payload.length / 3);
  const maxOutputTokens = Math.max(128, Math.min(MAX_OUTPUT_TOKENS, options.maxOutputTokens ?? MAX_OUTPUT_TOKENS));
  const reserveRm = estimateCost(paidModel, estimatedInputTokens, maxOutputTokens);
  const attemptedModels: string[] = [];
  let reservationId: string | null = null;
  let fallbackReason: string | undefined;

  if (reserveRm <= maxRequestCostRm) {
    const id = crypto.randomUUID();
    if (await reserveBudget(db, id, paidModel, task, reserveRm, budgetRm)) reservationId = id;
    else fallbackReason = "ILMU RM budget cap reached; skipped paid model.";
  } else {
    fallbackReason = "Estimated request cost exceeded the per-request safety cap.";
  }

  if (!reservationId) {
    return { ok: false, text: null, reason: "budget_limit", attemptedModels, fallbackReason, providerMessage: fallbackReason };
  }
  const modelQueue = [paidModel];
  let lastFailure: IlmuAdviceResult = { ok: false, text: null, reason: "provider_error" };

  for (let index = 0; index < modelQueue.length; index++) {
    const model = modelQueue[index];
    attemptedModels.push(model);
    let response: Response;
    try {
      response = await fetcher(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: options.systemInstruction ?? (options.outputFormat === "structured" ? PORTFOLIO_SYSTEM_INSTRUCTION + " " + PORTFOLIO_STRUCTURED_OUTPUT_INSTRUCTION : PORTFOLIO_SYSTEM_INSTRUCTION) },
            { role: "user", content: payload },
          ],
          temperature: 0.2,
          max_tokens: maxOutputTokens,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      });
    } catch (error) {
      const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      if (model === paidModel && reservationId) {
        await settleUsage(db, reservationId, { status: "failed", fallbackReason: timeout ? "timeout" : "network_error" });
        reservationId = null;
      }
      lastFailure = { ok: false, text: null, reason: timeout ? "timeout" : "provider_error", providerMessage: timeout ? "ILMU request timed out." : "ILMU network request failed." };
      if (model === paidModel) {
        return { ...lastFailure, attemptedModels, fallbackReason: "ILMU paid model transport failed; Gemini fallback required." };
      }
      continue;
    }

    if (!response.ok) {
      const raw = await response.text();
      const error = parseError(raw);
      const headerCode = response.headers.get("x-ilmu-error-code") ?? "";
      const insufficient = isInsufficientCredit(response.status, headerCode, error.code, error.message);
      const reason: IlmuFailureReason = insufficient ? "insufficient_credit" : response.status === 403 || response.status === 404 ? "model_unavailable" : response.status === 429 ? "rate_limited" : "provider_error";
      lastFailure = { ok: false, text: null, reason, providerStatus: response.status, providerCode: headerCode || error.code, providerMessage: error.message };
      if (model === paidModel) {
        if (reservationId) {
          await settleUsage(db, reservationId, { status: "failed", fallbackReason: insufficient ? "insufficient_credit" : "provider_error" });
          reservationId = null;
        }
        if (insufficient) {
          fallbackReason = "Insufficient ILMU credit/quota; switched directly to ILMU free-plan models.";
          modelQueue.push(...FREE_PLAN_MODELS);
        } else {
          return { ...lastFailure, attemptedModels, fallbackReason: "ILMU paid model failed without confirmed credit/quota exhaustion; Gemini fallback required." };
        }
      }
      console.warn("[ilmu] model request failed", { model, status: response.status, code: headerCode || error.code, insufficientCredit: insufficient });
      continue;
    }

    let data: unknown;
    try { data = await response.json(); } catch {
      if (model === paidModel && reservationId) {
        // HTTP 200 may still have consumed tokens; retain the conservative reservation when usage is unreadable.
        await settleUsage(db, reservationId, { status: "failed", costRm: reserveRm, fallbackReason: "invalid_json" });
        reservationId = null;
      }
      return { ok: false, text: null, reason: "invalid_response", attemptedModels, providerStatus: response.status, providerMessage: "ILMU returned a non-JSON response.", fallbackReason: "ILMU returned invalid JSON; deterministic report fallback required." };
    }
    const usage = tokenUsage(data);
    const cost = estimateCost(model, usage.prompt, usage.completion, usage.cached);
    const settledCost = usage.prompt + usage.completion > 0 ? cost : model === paidModel ? reserveRm : 0;
    let text = responseText(data);
    if (!text || text.length > 12_000) {
      if (model === paidModel && reservationId) {
        await settleUsage(db, reservationId, { status: "failed", promptTokens: usage.prompt, completionTokens: usage.completion, cachedTokens: usage.cached, costRm: settledCost, fallbackReason: "invalid_output" });
        reservationId = null;
      }
      return { ok: false, text: null, reason: "invalid_response", attemptedModels, providerStatus: response.status, providerMessage: "ILMU returned an empty or oversized response.", fallbackReason: "ILMU returned empty or oversized output; deterministic report fallback required." };
    }
    const evidence = {
      report: options.aiContext?.report ?? report,
      newsContext: options.aiContext?.newsContext ?? options.newsContext,
      newsDecision: options.aiContext?.newsDecision ?? options.newsDecision,
      positionScenarios: options.aiContext?.positionScenarios ?? options.positionScenarios,
    };
    if (options.outputFormat === "structured") {
      const parsed = parseAndResolveStructuredAiOutput(text, evidence.report, evidence);
      if (!parsed.ok || !parsed.markdown) {
        console.warn("[ai] structured output rejected", { provider: "ilmu", reasonCode: parsed.reasonCode ?? "invalid_output" });
        if (model === paidModel && reservationId) {
          await settleUsage(db, reservationId, {
            status: "failed", promptTokens: usage.prompt, completionTokens: usage.completion,
            cachedTokens: usage.cached, costRm: settledCost, fallbackReason: "structured_output_rejected",
          });
          reservationId = null;
        }
        return { ok: false, text: null, reason: "invalid_response", attemptedModels, providerStatus: response.status,
          providerMessage: "AI structured output failed validation.",
          fallbackReason: "ILMU structured output failed validation; deterministic report fallback required." };
      }
      text = parsed.markdown;
    }
    if (options.validationMode === "shadow" || options.validationMode === "on") {
      const validation = validateAiText(text, {
        report: evidence.report, newsContext: evidence.newsContext, newsDecision: evidence.newsDecision,
        positionScenarios: evidence.positionScenarios,
      });
      if (!validation.valid) {
        console.warn("[ai] output evidence validation", {
          provider: "ilmu", mode: options.validationMode, unsupportedCount: validation.unsupportedCount,
        });
        if (options.validationMode === "on") {
          if (model === paidModel && reservationId) {
            await settleUsage(db, reservationId, {
              status: "failed", promptTokens: usage.prompt, completionTokens: usage.completion,
              cachedTokens: usage.cached, costRm: settledCost, fallbackReason: "numeric_evidence_rejected",
            });
            reservationId = null;
          } else {
            await db.prepare("INSERT INTO ai_provider_usage (id,provider,model,task_type,prompt_tokens,completion_tokens,cached_tokens,estimated_cost_rm,status,fallback_reason,created_at) VALUES (?,'ilmu',?,?,?,?,?,0,'failed',?,?)")
              .bind(crypto.randomUUID(), model, task, usage.prompt, usage.completion, usage.cached, "numeric_evidence_rejected", new Date().toISOString()).run();
          }
          return { ok: false, text: null, reason: "invalid_response", attemptedModels, providerStatus: response.status,
            providerMessage: "ILMU output contained unsupported numeric claims.",
            fallbackReason: "ILMU response failed numeric evidence validation; deterministic report fallback required." };
        }
      }
    }
    if (model === paidModel && reservationId) {
      // If usage is absent, retain the conservative reservation rather than under-reporting spend.
      await settleUsage(db, reservationId, {
        status: "success",
        promptTokens: usage.prompt,
        completionTokens: usage.completion,
        cachedTokens: usage.cached,
        costRm: usage.prompt + usage.completion > 0 ? cost : reserveRm,
      });
      reservationId = null;
    } else {
      const id = crypto.randomUUID();
      await db.prepare("INSERT INTO ai_provider_usage (id,provider,model,task_type,prompt_tokens,completion_tokens,cached_tokens,estimated_cost_rm,status,fallback_reason,created_at) VALUES (?,'ilmu',?,?,?,?,?,0,'success',?,?)")
        .bind(id, model, task, usage.prompt, usage.completion, usage.cached, fallbackReason ?? null, new Date().toISOString()).run();
    }
    console.info("[ai] request completed", { provider: "ilmu", model, task, promptTokens: usage.prompt, completionTokens: usage.completion, cachedTokens: usage.cached, estimatedCostRm: Number((model === paidModel ? (usage.prompt + usage.completion > 0 ? cost : reserveRm) : 0).toFixed(6)), fallbackReason: fallbackReason ?? null });
    return {
      ok: true, text, model, attemptedModels, promptTokens: usage.prompt,
      completionTokens: usage.completion, cachedTokens: usage.cached,
      estimatedCostRm: model === paidModel ? (usage.prompt + usage.completion > 0 ? cost : reserveRm) : 0,
      fallbackReason,
    };
  }

  return { ...lastFailure, attemptedModels, fallbackReason: fallbackReason ?? "ILMU free-plan models were unavailable; Gemini fallback required." };
}

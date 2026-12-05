import type { ComputedReport } from "../calc/report";
import type { PortfolioNewsContext } from "../news/context";
import type { NewsAwarePortfolioDecision } from "../calc/news-assessment";
import type { ReportPositionScenarioContext } from "../calc/position-scenarios";
import { PORTFOLIO_SYSTEM_INSTRUCTION, PORTFOLIO_STRUCTURED_OUTPUT_INSTRUCTION } from "./prompt";
import type { AiContextPayload } from "./context";
import { parseAndResolveStructuredAiOutput } from "./structured-output";
import { validateAiText, type AiOutputValidationMode } from "./validation";
export { PORTFOLIO_SYSTEM_INSTRUCTION, PROMPT_VERSION } from "./prompt";

export const GEMINI_MODEL = "gemini-3.8-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const DEFAULT_FALLBACKS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];
const ALLOWED_FREE_MODELS = new Set([GEMINI_MODEL, ...DEFAULT_FALLBACKS]);
const MAX_ATTEMPTS_PER_MODEL = 2;
const MAX_INLINE_RETRY_DELAY_MS = 1_500;
const MAX_RETRY_AFTER_MS = 120_000;


export type GeminiFailureReason =
  | "http_error" | "invalid_response" | "timeout" | "unconfigured"
  | "quota_exhausted" | "auth_error" | "request_rejected" | "temporarily_unavailable";

export interface GeminiAdviceResult {
  ok: boolean;
  text: string | null;
  model?: string;
  reason?: GeminiFailureReason;
  attemptedModels?: string[];
  retryAfterMs?: number | null;
  providerStatus?: number;
  providerMessage?: string;
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
}

export function getGeminiModelCandidates(primary?: string, configuredFallbacks?: string): string[] {
  const preferred = primary?.trim();
  const selectedPrimary = preferred && ALLOWED_FREE_MODELS.has(preferred) ? preferred : GEMINI_MODEL;
  const configured = (configuredFallbacks ?? "")
    .split(",").map(value => value.trim()).filter(model => ALLOWED_FREE_MODELS.has(model));
  const fallbacks = configured.length ? configured : DEFAULT_FALLBACKS;
  return [...new Set([selectedPrimary, ...fallbacks])];
}

function extractOutputText(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  if (typeof root.output_text === "string" && root.output_text.trim()) return root.output_text.trim();
  if (Array.isArray(root.steps)) {
    const parts: string[] = [];
    for (const step of root.steps) {
      if (!step || typeof step !== "object") continue;
      const item = step as Record<string, unknown>;
      if (item.type !== "model_output" || !Array.isArray(item.content)) continue;
      for (const content of item.content) {
        if (content && typeof content === "object") {
          const block = content as Record<string, unknown>;
          if ((block.type === "text" || block.type === "output_text") && typeof block.text === "string") parts.push(block.text);
        }
      }
    }
    const text = parts.join("\n").trim();
    return text || null;
  }
  return null;
}

/** Shape-only diagnostics. Never logs prompts, generated text, keys or raw provider bodies. */
function describeInvalidInteraction(data: unknown): string {
  if (!data || typeof data !== "object") return "Gemini returned a non-object JSON response.";
  const root = data as Record<string, unknown>;
  const keys = Object.keys(root).sort().slice(0, 16);
  const status = typeof root.status === "string" ? root.status : "missing";
  const stepTypes = Array.isArray(root.steps)
    ? root.steps.slice(0, 12).map(step => step && typeof step === "object" && typeof (step as Record<string, unknown>).type === "string" ? String((step as Record<string, unknown>).type) : "unknown")
    : [];
  const contentTypes = Array.isArray(root.steps) ? root.steps.flatMap(step => {
    if (!step || typeof step !== "object") return [];
    const item = step as Record<string, unknown>;
    return Array.isArray(item.content) ? item.content.slice(0, 12).map(block => block && typeof block === "object" && typeof (block as Record<string, unknown>).type === "string" ? String((block as Record<string, unknown>).type) : "unknown") : [];
  }).slice(0, 16) : [];
  const outputTextChars = typeof root.output_text === "string" ? root.output_text.length : 0;
  const usage = root.usage && typeof root.usage === "object" ? root.usage as Record<string, unknown> : {};
  const outputTokens = typeof usage.total_output_tokens === "number" ? usage.total_output_tokens : null;
  const textBlocks = Array.isArray(root.steps) ? root.steps.reduce((count, step) => {
    if (!step || typeof step !== "object") return count;
    const item = step as Record<string, unknown>;
    if (!Array.isArray(item.content)) return count;
    return count + item.content.filter(block => block && typeof block === "object" && ["text", "output_text"].includes(String((block as Record<string, unknown>).type)) && typeof (block as Record<string, unknown>).text === "string").length;
  }, 0) : 0;
  const providerError = root.error && typeof root.error === "object" ? root.error as Record<string, unknown> : null;
  const errorCode = providerError && (typeof providerError.code === "string" || typeof providerError.code === "number") ? String(providerError.code) : null;
  const errorMessage = providerError && typeof providerError.message === "string"
    ? providerError.message.replace(/\s+/g, " ").replace(/(?:AIza[0-9A-Za-z_-]{20,})/g, "[redacted]").slice(0, 120)
    : null;
  return [
    "Gemini response not usable", "status=" + status,
    "steps=" + (stepTypes.join(",") || "none"), "textBlocks=" + textBlocks,
    "outputTextChars=" + outputTextChars, outputTokens !== null ? "outputTokens=" + outputTokens : "", "contentTypes=" + (contentTypes.join(",") || "none"),
    "topLevelKeys=" + keys.join(","), errorCode ? "errorCode=" + errorCode : "",
    errorMessage ? "error=" + errorMessage : "",
  ].filter(Boolean).join("; ").slice(0, 500);
}

function parseRetryAfterMs(response: Response, body: string): number {
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(MAX_RETRY_AFTER_MS, seconds * 1000);
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - Date.now()));
  }
  const match = body.match(/"retryDelay"\s*:\s*"([\d.]+)s"/i);
  return match ? Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Number(match[1]) * 1000)) : 0;
}

function isQuotaFailure(status: number, message: string): boolean {
  return (status === 403 || status === 429) &&
    /quota|rate.?limit|resource.?exhausted|requests per day|limit exceeded/i.test(message);
}

function transientStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function generationConfigForModel(): Record<string, number> {
  // The Interactions API rejects the generateContent thinking controls
  // (thinking_budget / thinking_level) inside generation_config.
  // Leave thinking at the model default for cross-version compatibility.
  return { temperature: 0.2, max_output_tokens: 3200 };
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function generatePortfolioAdvice(
  question: string,
  report: ComputedReport,
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch,
  options: { primaryModel?: string; fallbackModels?: string; timeoutMs?: number; newsContext?: PortfolioNewsContext; newsDecision?: NewsAwarePortfolioDecision; positionScenarios?: ReportPositionScenarioContext[]; conversationHistory?: Array<{role:"user"|"assistant";content:string}>; validationMode?: AiOutputValidationMode; aiContext?: AiContextPayload; outputFormat?: "legacy" | "structured" } = {},
): Promise<GeminiAdviceResult> {
  if (!apiKey?.trim()) return { ok: false, text: null, reason: "unconfigured" };
  const payload = JSON.stringify({
    user_question: question,
    question_route: options.aiContext?.route ?? null,
    context_scope: options.aiContext?.scope ?? "portfolio",
    what_changed: options.aiContext?.whatChanged ?? [],
    context_limitations: options.aiContext?.limitations ?? [],
    conversation_context: options.conversationHistory ?? [],
    computed_portfolio_report: options.aiContext?.report ?? report,
    news_context: options.aiContext?.newsContext ?? options.newsContext ?? null,
    deterministic_news_decision: options.aiContext?.newsDecision ?? options.newsDecision ?? null,
    deterministic_position_scenarios: options.aiContext?.positionScenarios ?? options.positionScenarios ?? null,
  });
  if (payload.length > 180_000) return { ok: false, text: null, reason: "invalid_response" };

  const models = getGeminiModelCandidates(options.primaryModel, options.fallbackModels);
  const attemptedModels: string[] = [];
  let lastStatus: number | undefined;
  let maxRetryAfterMs = 0;
  let sawQuota = false;
  let sawInvalid = false;
  let lastProviderMessage: string | undefined;

  for (const model of models) {
    attemptedModels.push(model);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_MODEL; attempt++) {
      let response: Response;
      try {
        response = await fetcher(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            model,
            store: false,
            system_instruction: options.outputFormat === "structured" ? PORTFOLIO_SYSTEM_INSTRUCTION + "\\n" + PORTFOLIO_STRUCTURED_OUTPUT_INSTRUCTION : PORTFOLIO_SYSTEM_INSTRUCTION,
            input: payload,
            generation_config: generationConfigForModel(),
          }),
          signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        console.warn("[gemini] provider transport failure", { model, attempt, reason: timedOut ? "timeout" : "network_error" });
        if (attempt < MAX_ATTEMPTS_PER_MODEL) {
          await wait(200 * attempt);
          continue;
        }
        lastStatus = 0;
        break;
      }

      lastStatus = response.status;
      if (!response.ok) {
        const raw = await response.text();
        let message = raw;
        try { message = String((JSON.parse(raw) as { error?: { message?: string } })?.error?.message ?? raw); } catch { /* do not expose provider body */ }
        lastProviderMessage = message.replace(/\s+/g, " ").replace(/(?:AIza[0-9A-Za-z_-]{20,})/g, "[redacted]").slice(0, 240);
        const quota = isQuotaFailure(response.status, message);
        const retryAfter = parseRetryAfterMs(response, raw);
        maxRetryAfterMs = Math.max(maxRetryAfterMs, retryAfter);
        if (quota || response.status === 429) sawQuota = true;
        console.warn("[gemini] model request failed", { model, status: response.status, attempt, quota, retryAfterMs: retryAfter });

        if (response.status === 401 || (response.status === 403 && !quota)) {
          return { ok: false, text: null, reason: "auth_error", attemptedModels, providerStatus: response.status, providerMessage: lastProviderMessage };
        }
        if (response.status === 404 || quota || response.status === 429) break;
        if (transientStatus(response.status)) {
          // Do not sleep through a long provider cooldown inside a Worker request.
          // Move to the next free model; surface the provider's retry window to the user.
          if (attempt < MAX_ATTEMPTS_PER_MODEL && response.status !== 429 && !quota && retryAfter <= MAX_INLINE_RETRY_DELAY_MS) {
            await wait(Math.max(200 * attempt, retryAfter));
            continue;
          }
          break;
        }
        return { ok: false, text: null, reason: "request_rejected", attemptedModels, providerStatus: response.status, providerMessage: lastProviderMessage };
      }

      let data: unknown;
      try { data = await response.json(); } catch {
        sawInvalid = true;
        lastProviderMessage = "Gemini returned HTTP 200 with a non-JSON response (content-type=" + (response.headers.get("content-type") ?? "missing") + ").";
        console.warn("[gemini] invalid JSON response", { model, attempt, contentType: response.headers.get("content-type") ?? "missing" });
        break;
      }
      const root = data && typeof data === "object" ? data as Record<string, unknown> : {};
      let text = extractOutputText(data);
      if (typeof root.status === "string" && root.status !== "completed") {
        sawInvalid = true;
        lastProviderMessage = describeInvalidInteraction(data);
        console.warn("[gemini] interaction not completed", { model, status: root.status, hasText: !!text, diagnostic: lastProviderMessage });
        break;
      }
      if (!text || text.length > 12_000) {
        sawInvalid = true;
        lastProviderMessage = describeInvalidInteraction(data);
        console.warn("[gemini] empty or oversized model output", { model, diagnostic: lastProviderMessage });
        break;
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
          console.warn("[ai] structured output rejected", { provider: "gemini", reasonCode: parsed.reasonCode ?? "invalid_output" });
          return { ok: false, text: null, reason: "invalid_response", attemptedModels,
            providerStatus: response.status, providerMessage: "AI structured output failed validation." };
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
            provider: "gemini", mode: options.validationMode, unsupportedCount: validation.unsupportedCount,
          });
          if (options.validationMode === "on") {
            return { ok: false, text: null, reason: "invalid_response", attemptedModels,
              providerStatus: response.status, providerMessage: "Gemini output contained unsupported numeric claims." };
          }
        }
      }
      const usage = root.usage && typeof root.usage === "object" ? root.usage as Record<string, unknown> : {};
      const promptTokens = Number(usage.total_input_tokens ?? usage.prompt_token_count ?? 0) || 0;
      const completionTokens = Number(usage.total_output_tokens ?? usage.candidates_token_count ?? 0) || 0;
      const cachedTokens = Number(usage.total_cached_tokens ?? usage.cached_content_token_count ?? 0) || 0;
      console.info("[ai] request completed", {
        provider: "gemini", model, task: "portfolio_analysis",
        promptTokens, completionTokens, cachedTokens, estimatedCostRm: 0,
      });
      return { ok: true, text, model, promptTokens, completionTokens, cachedTokens };
    }
  }

  if (sawQuota && attemptedModels.length > 0 && (lastStatus === 429 || lastStatus === 403)) {
    return { ok: false, text: null, reason: "quota_exhausted", attemptedModels, retryAfterMs: maxRetryAfterMs || null, providerStatus: lastStatus };
  }
  return {
    ok: false,
    text: null,
    reason: sawInvalid ? "invalid_response" : "temporarily_unavailable",
    attemptedModels,
    retryAfterMs: maxRetryAfterMs || null,
    providerStatus: lastStatus,
    providerMessage: lastProviderMessage || undefined,
  };
}

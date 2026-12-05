import type { ComputedReport } from "../calc/report";
import type { PortfolioNewsContext } from "../news/context";
import type { NewsAwarePortfolioDecision } from "../calc/news-assessment";
import type { ReportPositionScenarioContext } from "../calc/position-scenarios";
import type { Env } from "../types";
import { generateIlmuPortfolioAdvice } from "./ilmu";
import { generatePortfolioAdvice } from "./gemini";
import type { AiOutputValidationMode } from "./validation";
import { buildAiContext } from "./context";

type ContextOptions = {
  newsContext?: PortfolioNewsContext;
  newsDecision?: NewsAwarePortfolioDecision;
  positionScenarios?: ReportPositionScenarioContext[];
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  validationMode?: AiOutputValidationMode;
};
export type RoutedAdviceResult = {
  ok: boolean;
  text: string | null;
  model?: string;
  reason?: string;
  attemptedModels?: string[];
  retryAfterMs?: number | null;
  providerStatus?: number;
  providerMessage?: string;
  provider?: "ilmu" | "gemini";
  fallbackReason?: string;
  estimatedCostRm?: number;
  promptTokens?: number;
  completionTokens?: number;
  cachedTokens?: number;
};
export async function generateRoutedPortfolioAdvice(
  question: string,
  report: ComputedReport,
  env: Env,
  db: NonNullable<Env["DB"]>,
  fetcher: typeof fetch = fetch,
  options: ContextOptions = {},
): Promise<RoutedAdviceResult> {
  const aiContext = buildAiContext(question, report, options);
  const providerOptions = {
    ...options,
    aiContext,
    newsContext: aiContext.newsContext ?? undefined,
    newsDecision: aiContext.newsDecision ?? undefined,
    positionScenarios: aiContext.positionScenarios,
    outputFormat: env.AI_OUTPUT_FORMAT_V2 === "on" || env.AI_OUTPUT_FORMAT_V2 === "shadow" ? "structured" as const : "legacy" as const,
    validationMode: env.AI_OUTPUT_VALIDATION === "on" ? "on" as const : env.AI_OUTPUT_VALIDATION === "shadow" ? "shadow" as const : "off" as const,
  };
  let ilmuFailure: Awaited<ReturnType<typeof generateIlmuPortfolioAdvice>> | null = null;
  if (env.ILMU_API_KEY) {
    try {
      ilmuFailure = await generateIlmuPortfolioAdvice(question, report, env.ILMU_API_KEY, db, fetcher, {
        task: "portfolio_analysis",
        budgetRm: (() => {
          const configured = Number(env.ILMU_BUDGET_RM ?? "20");
          return Number.isFinite(configured) ? Math.min(20, Math.max(0, configured)) : 20;
        })(),
        maxRequestCostRm: (() => {
          const configured = Number(env.ILMU_MAX_REQUEST_COST_RM ?? "0.35");
          return Number.isFinite(configured) ? Math.max(0, configured) : 0.35;
        })(),
        ...providerOptions,
      });
      if (ilmuFailure.ok && ilmuFailure.text) return { ...ilmuFailure, provider: "ilmu" };
    } catch (error) {
      console.warn("[ai] ILMU provider setup/usage ledger failed; trying Gemini", {
        reason: error instanceof Error ? error.message.slice(0, 160) : "unknown",
      });
      ilmuFailure = { ok: false, text: null, reason: "provider_error", fallbackReason: "ILMU usage ledger or provider setup failed; Gemini fallback used." };
    }
  }

  // A 200 response rejected by numeric evidence validation is not a provider outage.
  // Stop here so the chat handler can show the deterministic report without model fan-out.
  if (ilmuFailure?.reason === "invalid_response") return { ...ilmuFailure, provider: "ilmu" };

  if (env.GEMINI_API_KEY) {
    const result = await generatePortfolioAdvice(question, report, env.GEMINI_API_KEY, fetcher, {
      primaryModel: env.GEMINI_MODEL,
      fallbackModels: env.GEMINI_MODEL_FALLBACKS,
      ...providerOptions,
    });
    if (result.ok && result.text) {
      const reason = ilmuFailure?.fallbackReason ?? (ilmuFailure ? "ILMU did not return usable output." : "ILMU_API_KEY is not configured.");
      const usage = { promptTokens: result.promptTokens ?? 0, completionTokens: result.completionTokens ?? 0, cachedTokens: result.cachedTokens ?? 0 };
      try {
        await db.prepare("INSERT INTO ai_provider_usage (id,provider,model,task_type,prompt_tokens,completion_tokens,cached_tokens,estimated_cost_rm,status,fallback_reason,created_at) VALUES (?,'gemini',?,'portfolio_analysis',?,?,?,0,'success',?,?)")
          .bind(crypto.randomUUID(), result.model ?? env.GEMINI_MODEL ?? "gemini-3.8-flash", usage.promptTokens, usage.completionTokens, usage.cachedTokens, reason, new Date().toISOString()).run();
      } catch (error) {
        console.warn("[ai] Gemini usage ledger write failed", { reason: error instanceof Error ? error.message.slice(0, 120) : "unknown" });
      }
      console.info("[ai] provider fallback", { from: "ilmu", to: "gemini", reason, model: result.model, ...usage, estimatedCostRm: 0 });
      return { ...result, provider: "gemini", fallbackReason: reason, estimatedCostRm: 0 };
    }
    return { ...result, provider: "gemini", fallbackReason: ilmuFailure?.fallbackReason };
  }
  return {
    ok: false,
    text: null,
    reason: "unconfigured",
    attemptedModels: ilmuFailure?.attemptedModels,
    providerStatus: ilmuFailure?.providerStatus,
    providerMessage: ilmuFailure?.providerMessage ?? "Configure ILMU_API_KEY or GEMINI_API_KEY as a Cloudflare Worker secret.",
    fallbackReason: ilmuFailure?.fallbackReason ?? "Neither AI provider is configured.",
  };
}

import type { ComputedReport, ComputedReportPosition } from "./report";
import type { ClassifiedNewsArticle, PortfolioNewsContext } from "../news/context";

export type NewsDecisionSignal = "positive" | "negative" | "mixed" | "unclear" | "no_recent_articles" | "unavailable";
export type NewsTechnicalAlignment = "supports" | "conflicts" | "mixed" | "no_clear_alignment" | "unknown";
export type NewsImpact = "hard_risk_gate" | "review_thesis" | "caution" | "supportive_not_a_buy_signal" | "no_change" | "insufficient_evidence";

export interface NewsAwarePositionDecision {
  ticker: string;
  name: string;
  technicalStatus: ComputedReportPosition["management"]["status"];
  technicalAction: ComputedReportPosition["management"]["actionLabel"];
  newsSignal: NewsDecisionSignal;
  technicalAlignment: NewsTechnicalAlignment;
  newsImpact: NewsImpact;
  decision: "reduce_risk" | "hold" | "wait" | "review_thesis";
  reasons: string[];
  evidence: Array<{
    title: string;
    publisher: string;
    publishedAt: string | null;
    freshness: string;
    categories: string[];
    headlineTone: string;
    eventNature: string;
    materiality: string;
    thesisRelevance: string;
    primarySourceVerified: false;
    url: string;
  }>;
  sl: number | null;
  tp1: number | null;
  tp2: number | null;
  trailingStop: number | null;
  marketFreshness: string;
  exitPlan: ComputedReportPosition["exitPlan"];
  addMoreAssessment: "blocked" | "not_assessed_without_purchase_size";
  levelConfidence: "verified" | "provisional" | "unavailable";
  levelBasis: { analysisMode: string; confidence: string; barsAvailable: number; note: string };
  concentration: { weightPct: number | null; basis: "combined_myr" | "currency_sleeve" | "native_portfolio" | "unavailable"; fxRate: number | null; fxAsOf: string | null };
}

export interface NewsAwarePortfolioDecision {
  generatedAt: string;
  policy: "deterministic_news_overlay_v1";
  positions: NewsAwarePositionDecision[];
  portfolioWarnings: string[];
  limitations: string[];
}

const NEGATIVE_MATERIAL = new Set(["capital_raise", "debt_or_liquidity", "regulatory_or_legal"]);
const POSITIVE_MATERIAL = new Set(["contract_or_order", "guidance", "dividend_or_buyback"]);

function isDirectionalNews(article: ClassifiedNewsArticle): boolean {
  return article.eventNature !== "general_commentary" &&
    article.eventNature !== "unclear" &&
    article.thesisRelevance !== "commentary_only" &&
    article.thesisRelevance !== "unassessed";
}

function signalFor(status: ClassifiedNewsArticle[] | undefined, newsStatus: string | undefined): NewsDecisionSignal {
  if (newsStatus === "unavailable") return "unavailable";
  if (newsStatus === "no_recent_articles" || !status?.length) return "no_recent_articles";
  const usable = status.filter(article =>
    (article.freshness === "fresh" || article.freshness === "recent") && isDirectionalNews(article));
  if (!usable.length) {
    const recentHeadlines = status.some(article => article.freshness === "fresh" || article.freshness === "recent");
    return recentHeadlines ? "no_recent_articles" : "unclear";
  }
  const positive = usable.filter(article => article.headlineTone === "potentially_positive").length;
  const negative = usable.filter(article => article.headlineTone === "potentially_negative").length;
  if (positive && negative) return "mixed";
  if (negative) return "negative";
  if (positive) return "positive";
  return "unclear";
}

function positionDecision(position: ComputedReportPosition, news: PortfolioNewsContext["positions"][number] | undefined, concentration: NewsAwarePositionDecision["concentration"]): NewsAwarePositionDecision {
  const articles = news?.articles ?? [];
  const signal = signalFor(articles, news?.newsStatus);
  const usable = articles.filter(article =>
    (article.freshness === "fresh" || article.freshness === "recent") && isDirectionalNews(article));
  const positive = usable.some(article => article.headlineTone === "potentially_positive");
  const negative = usable.some(article => article.headlineTone === "potentially_negative");
  const materialNegative = usable.some(article => article.headlineTone === "potentially_negative" &&
    (article.materiality === "high" || article.categories.some(category => NEGATIVE_MATERIAL.has(category))));
  const materialPositive = usable.some(article => article.headlineTone === "potentially_positive" &&
    article.eventNature === "company_specific" && article.materiality !== "unverified" &&
    article.categories.some(category => POSITIVE_MATERIAL.has(category)));
  const technicalPositive = position.indicators?.signal.label === "Positive";
  const technicalNegative = position.indicators?.signal.label === "Negative";
  let technicalAlignment: NewsTechnicalAlignment = "unknown";
  if (positive && negative) technicalAlignment = "mixed";
  else if (positive && technicalPositive) technicalAlignment = "supports";
  else if (negative && technicalNegative) technicalAlignment = "supports";
  else if ((positive && technicalNegative) || (negative && technicalPositive)) technicalAlignment = "conflicts";
  else if (signal === "unclear" || signal === "no_recent_articles" || signal === "unavailable") technicalAlignment = "no_clear_alignment";

  const reasons: string[] = [];
  let decision: NewsAwarePositionDecision["decision"] = "hold";
  let newsImpact: NewsImpact = "no_change";

  // Hard deterministic portfolio gates always outrank headline sentiment.
  if (position.management.status === "stop_breached") {
    decision = "reduce_risk";
    newsImpact = "hard_risk_gate";
    reasons.push("The existing reference stop is reached or breached. News cannot override this risk gate.");
  } else if (position.freshness.status !== "fresh") {
    decision = "wait";
    newsImpact = "insufficient_evidence";
    reasons.push("Market data is stale or freshness is unknown. Do not increase exposure using an outdated price.");
  } else if (position.management.status === "ipo_early_stage" || position.management.status === "limited_history") {
    decision = "wait";
    newsImpact = "insufficient_evidence";
    reasons.push("The chart uses provisional short-history levels. Headlines cannot replace the missing technical history.");
  } else if (position.management.status === "stop_watch" || position.management.status === "review_risk") {
    decision = "reduce_risk";
    newsImpact = "hard_risk_gate";
    reasons.push("The existing technical risk status requires caution before considering additional exposure.");
  } else if (materialNegative || signal === "negative") {
    decision = "review_thesis";
    newsImpact = "review_thesis";
    reasons.push(materialNegative
      ? "Recent negative headlines include a potentially material capital, debt/liquidity or legal/regulatory topic. Verify the original source and reassess the investment thesis."
      : "Recent headlines have a negative keyword tone. Verify the source and reassess the thesis; headline classification is not proof.");
  } else if (signal === "mixed" || technicalAlignment === "conflicts") {
    decision = "wait";
    newsImpact = "caution";
    reasons.push("News evidence is mixed or conflicts with the technical signal. Wait for source verification and clearer price confirmation.");
  } else if (materialPositive || (signal === "positive" && technicalAlignment === "supports")) {
    decision = "hold";
    newsImpact = "supportive_not_a_buy_signal";
    reasons.push("Some recent headlines appear supportive and/or align with the technical signal. This does not justify adding automatically; cash, concentration and a defined purchase size still need checking.");
  } else if (signal === "unavailable" || signal === "unclear") {
    decision = "wait";
    newsImpact = "insufficient_evidence";
    reasons.push("News evidence is unavailable or unclear. Do not treat missing or ambiguous coverage as positive.");
  } else {
    decision = position.management.actionLabel === "Wait" ? "wait"
      : position.management.actionLabel === "Reduce Risk" ? "reduce_risk" : "hold";
    reasons.push("No recent, directional headline evidence changes the existing deterministic position-management assessment.");
  }

  if (concentration.weightPct !== null && concentration.weightPct > 25) reasons.push(
    concentration.basis === "combined_myr"
      ? "The existing position exceeds the 25% review threshold of the combined portfolio, valued in MYR using the supplied fresh USD/MYR rate."
      : "The existing position exceeds 25% of its own currency sleeve. A reliable cross-currency total is unavailable, so this is not presented as a whole-portfolio percentage."
  );
  if (position.management.status === "tp1_reached") reasons.push("TP1 is reached: follow the existing partial-profit plan; do not increase size solely because of positive headlines.");
  if (position.management.status === "tp2_reached") reasons.push("TP2 is reached: review the remaining position under the existing exit plan.");
  if (position.management.status === "protect_gains") reasons.push("The current stop protects gains. Do not widen it or increase risk merely because headlines look positive.");

  if (signal === "no_recent_articles" && articles.length) reasons.push("Available headlines are general or commentary-only and provide no relevant directional evidence for this issuer.");
  if (news?.newsStatus === "no_recent_articles") reasons.push("No recent headlines were returned. This is not evidence that no material company news exists.");
  if (news?.newsStatus === "unavailable") reasons.push("News retrieval failed for this ticker; coverage is unavailable, not negative or positive.");
  if (!articles.length && news?.newsStatus !== "unavailable" && news?.newsStatus !== "no_recent_articles") reasons.push("No usable article evidence is available for this position.");

  return {
    ticker: position.portfolio.ticker,
    name: position.name,
    technicalStatus: position.management.status,
    technicalAction: position.management.actionLabel,
    newsSignal: signal,
    technicalAlignment,
    newsImpact,
    decision,
    reasons,
    evidence: articles.slice(0, 5).map(article => ({
      title: article.title,
      publisher: article.publisher,
      publishedAt: article.publishedAt,
      freshness: article.freshness,
      categories: article.categories,
      headlineTone: article.headlineTone,
      eventNature: article.eventNature,
      materiality: article.materiality,
      thesisRelevance: article.thesisRelevance,
      primarySourceVerified: article.primarySourceVerified,
      url: article.url,
    })),
    sl: position.bracket.stopLoss,
    tp1: position.bracket.takeProfit1,
    tp2: position.bracket.takeProfit2,
    trailingStop: position.trailing?.effectiveStop ?? null,
    marketFreshness: position.freshness.status,
    exitPlan: position.exitPlan,
    addMoreAssessment: "not_assessed_without_purchase_size",
    levelConfidence: position.bracket.status === "insufficient_data" || position.bracket.stopLoss === null
      ? "unavailable" : position.bracket.analysisMode !== "standard" || position.bracket.confidence !== "standard" ? "provisional" : "verified",
    levelBasis: {
      analysisMode: position.bracket.analysisMode,
      confidence: position.bracket.confidence,
      barsAvailable: position.bracket.barsAvailable,
      note: position.bracket.analysisMode !== "standard" || position.bracket.confidence !== "standard"
        ? "Provisional levels from limited history; do not treat as fully validated technical levels."
        : position.bracket.status === "insufficient_data" || position.bracket.stopLoss === null
          ? "Insufficient data to establish a valid technical bracket." : "Standard technical history and bracket inputs are available.",
    },
    concentration,
  };
}

export function buildNewsAwarePortfolioDecision(
  report: ComputedReport,
  news: PortfolioNewsContext,
  fx?: { rate: number; asOf: string } | null,
): NewsAwarePortfolioDecision {
  const byTicker = new Map(news.positions.map(position => [position.ticker.toUpperCase(), position]));
  const hasUsd = report.currencies.some(currency => currency.currency === "USD");
  const hasMyr = report.currencies.some(currency => currency.currency === "MYR");
  const usd = report.currencies.find(currency => currency.currency === "USD")?.totalValue ?? (hasUsd ? null : 0);
  const myr = report.currencies.find(currency => currency.currency === "MYR")?.totalValue ?? (hasMyr ? null : 0);
  const canCombine = hasUsd && hasMyr && usd !== null && myr !== null && !!fx && Number.isFinite(fx.rate) && fx.rate > 0;
  const combinedMyr = canCombine ? myr! + usd! * fx!.rate : null;
  const combinedFxRate = hasUsd && hasMyr && fx ? fx.rate : null;
  const positions = report.positions
    .filter(position => position.assetType !== "mmf" && position.portfolio.quantity > 0)
    .map(position => {
      const marketValue = position.portfolio.marketValue;
      const combinedWeight = combinedMyr !== null && combinedMyr > 0 && marketValue !== null
        ? ((position.portfolio.currency === "USD" && hasMyr ? marketValue * (fx?.rate ?? 1) : marketValue) / combinedMyr) * 100
        : null;
      const weightPct = combinedWeight ?? position.portfolio.weightPct ?? null;
      const basis = combinedWeight !== null ? "combined_myr" as const
        : position.portfolio.weightPct !== null ? (hasUsd && hasMyr ? "currency_sleeve" as const : "native_portfolio" as const)
        : "unavailable" as const;
      return positionDecision(position, byTicker.get(position.portfolio.ticker.toUpperCase()), {
        weightPct, basis, fxRate: combinedWeight !== null ? combinedFxRate : null,
        fxAsOf: combinedWeight !== null ? fx?.asOf ?? null : null,
      });
    });
  const portfolioWarnings: string[] = [];
  for (const currency of report.currencies) {
    if (currency.totalValue === null) portfolioWarnings.push(currency.currency + " portfolio valuation is incomplete; concentration and buying power cannot be fully assessed.");
    if (currency.cash <= 0) portfolioWarnings.push(currency.currency + " cash balance is zero or unavailable for additional purchases.");
  }
  if (hasUsd && hasMyr && combinedMyr === null) portfolioWarnings.push("Cross-currency concentration is unavailable because a fresh USD/MYR rate or complete currency valuation is missing. Per-position percentages are shown only within each currency sleeve.");
  if (news.coverage.unavailableTickers.length) portfolioWarnings.push("News provider unavailable for: " + news.coverage.unavailableTickers.join(", ") + ".");
  return {
    generatedAt: report.generatedAt,
    policy: "deterministic_news_overlay_v1",
    positions,
    portfolioWarnings,
    limitations: [
      "Headlines are unverified discovery evidence. Confirm material events against company, exchange or regulator announcements.",
      "Event nature separates company-specific fundamentals from sector context and general commentary; materiality is a keyword-based verification priority, not a verified impact rating.",
      "This overlay does not create a new buy order or automatically change an existing holding action.",
      "Add-more assessment requires a separately sized purchase scenario; no assumed spend or quantity is invented.",
      "SL, TP1, TP2 and trailing-stop values are copied from the deterministic report and are not recalculated by news.",
      "Exit quantities are calculated automatically from each holding’s technical evidence when its instrument lot increment is known; otherwise quantities remain unavailable.",
      "Cross-currency concentration is calculated only when both currency valuations are complete and a fresh USD/MYR rate is supplied; otherwise percentages are explicitly scoped to the native currency sleeve.",
      "USD and MYR cash, exposure and risk remain separate; the optional combined MYR denominator is for concentration comparison only.",
    ],
  };
}

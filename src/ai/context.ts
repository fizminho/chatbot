import type { ComputedReport, ComputedReportPosition } from "../calc/report";
import type { PortfolioNewsContext } from "../news/context";
import type { NewsAwarePortfolioDecision } from "../calc/news-assessment";
import type { ReportPositionScenarioContext } from "../calc/position-scenarios";

export type AiQuestionIntent = "position_review" | "portfolio_risk" | "news" | "opportunity" | "what_changed" | "general";
export interface AiQuestionRoute { intent: AiQuestionIntent; ticker: string | null }
export interface AiContextOptions {
  newsContext?: PortfolioNewsContext;
  newsDecision?: NewsAwarePortfolioDecision;
  positionScenarios?: ReportPositionScenarioContext[];
}
export interface AiContextPayload {
  route: AiQuestionRoute;
  scope: "position" | "portfolio";
  report: Record<string, unknown>;
  newsContext: PortfolioNewsContext | null;
  newsDecision: NewsAwarePortfolioDecision | null;
  positionScenarios: ReportPositionScenarioContext[];
  whatChanged: Array<{ticker:string;previousAction:string|null;action:string;transition:string;asOfDate:string;reasons:string[]}>;
  limitations: string[];
}

function matchedTickers(question: string, report: ComputedReport): string[] {
  const normalized = question.toLocaleUpperCase();
  return report.positions
    .map(position => position.portfolio.ticker)
    .sort((a,b) => b.length-a.length)
    .filter(symbol => {
      const index = normalized.indexOf(symbol.toLocaleUpperCase());
      return index >= 0 &&
        (index === 0 || !/[A-Z0-9]/.test(normalized[index - 1])) &&
        (index + symbol.length === normalized.length || !/[A-Z0-9]/.test(normalized[index + symbol.length]));
    });
}

export function routeAiQuestion(question: string, report: ComputedReport): AiQuestionRoute {
  const matches = matchedTickers(question, report);
  const ticker = matches.length === 1 ? matches[0] : null;
  const lower = question.toLowerCase();
  if (/what changed|since yesterday|changed since|change since|yesterday vs|today vs yesterday/.test(lower)) {
    return { intent: "what_changed", ticker };
  }
  if (/news|headline|earnings|announcement|filing|lawsuit|contract/.test(lower)) {
    return { intent: "news", ticker };
  }
  if (/opportunit|daily loser|loser|decliner|candidate|screen|top gainer|top loser/.test(lower)) {
    return { intent: "opportunity", ticker };
  }
  if (/risk|drawdown|var\b|expected shortfall|correlation|beta|concentration|volatility/.test(lower)) {
    const portfolioWide = /portfolio|overall|correlation|beta|drawdown|var\b|expected shortfall|concentration/.test(lower);
    if (ticker && !portfolioWide) return { intent: "position_review", ticker };
    return { intent: "portfolio_risk", ticker: null };
  }
  if (ticker) return { intent: "position_review", ticker };
  if (/portfolio review|review my portfolio|overall portfolio/.test(lower)) {
    return { intent: "portfolio_risk", ticker: null };
  }
  return { intent: "general", ticker: null };
}

function unique(values: string[]): string[] { return [...new Set(values)].slice(0,5); }

function selectTickers(route: AiQuestionRoute, report: ComputedReport): string[] {
  if (route.ticker) return [route.ticker];
  const changed = report.positions
    .filter(position => position.decisionV2 && (position.decisionV2.transition !== "unchanged" ||
      (position.decisionV2.previousAction !== null && position.decisionV2.previousAction !== position.decisionV2.action)))
    .map(position => position.portfolio.ticker);
  const risk = (report.portfolioRiskV2?.positions ?? [])
    .slice().sort((a,b) => (b.shareOfPortfolioRiskPct ?? -1)-(a.shareOfPortfolioRiskPct ?? -1))
    .map(position => position.ticker);
  const actionQueue = Array.isArray(report.actionQueue) ? report.actionQueue : [];
  const attention = actionQueue.map(item => item.ticker);
  const combinedPositions = Array.isArray(report.combinedPortfolio?.positions) ? report.combinedPortfolio.positions : [];
  const weighted = combinedPositions.slice().sort((a,b) => (b.weightPct ?? -1)-(a.weightPct ?? -1)).map(position => position.ticker);
  const candidates = route.intent === "what_changed" ? [...changed,...attention,...risk]
    : route.intent === "portfolio_risk" ? [...risk,...attention,...weighted]
    : [...attention,...risk,...weighted];
  return unique(candidates);
}

function filterNews(context: PortfolioNewsContext | undefined, tickers: Set<string>): PortfolioNewsContext | null {
  if (!context) return null;
  const positions = context.positions.filter(position => tickers.has(position.ticker));
  return {
    ...context,
    positions,
    coverage: {
      requested: positions.length,
      successful: positions.filter(position => position.newsStatus !== "unavailable").length,
      unavailableTickers: context.coverage.unavailableTickers.filter(ticker => tickers.has(ticker)),
      partialTickers: context.coverage.partialTickers.filter(ticker => tickers.has(ticker)),
    },
  };
}

/**
 * The model receives one effective set of levels. Compatibility duplicates are removed so a second, conflicting
 * bracket or trailing-stop value cannot be quoted as if it were authoritative.
 */
function slimPositionForAi(position: ComputedReportPosition): Record<string, unknown> {
  const { trailing: _legacyTrailing, bracketV2, trailingV2, indicators, ...rest } = position as ComputedReportPosition & { trailing?: unknown };
  const out: Record<string, unknown> = { ...rest };
  if (bracketV2) {
    out.levelDetails = {
      stopBasis: bracketV2.stopBasis,
      lossCapBinding: bracketV2.lossCapBinding,
      targetMethod: bracketV2.targetMethod,
      target2Method: bracketV2.target2Method,
      recentHigherLow: bracketV2.recentHigherLow,
      breakevenWinRateGross: bracketV2.breakevenWinRateGross,
      breakevenWinRateNet: bracketV2.breakevenWinRateNet,
      feeEstimateComplete: bracketV2.feeEstimateComplete,
      tickSize: bracketV2.tickSize,
    };
  }
  if (trailingV2) {
    const { timeStopAdvisory: _unused, ...trailingRest } = trailingV2 as typeof trailingV2 & { timeStopAdvisory?: unknown };
    out.trailingV2 = trailingRest;
  }
  if (indicators) {
    if (position.bracket?.levelSource === "structural") {
      const { signal: _ruleCount, ...indicatorRest } = indicators;
      out.indicators = indicatorRest;
    } else out.indicators = indicators;
  }
  return out;
}

/** Produces a bounded report slice. Portfolio-wide MYR totals remain intact; the full position inventory is never sent. */
export function buildAiContext(question: string, report: ComputedReport, options: AiContextOptions = {}): AiContextPayload {
  const route = routeAiQuestion(question, report);
  const selectedTickers = selectTickers(route, report);
  const tickers = new Set(selectedTickers);
  const positions: ComputedReportPosition[] = report.positions.filter(position => tickers.has(position.portfolio.ticker));
  const actionQueue = Array.isArray(report.actionQueue) ? report.actionQueue : [];
  const combined = report.combinedPortfolio ?? null;
  const sourceFreshness = report.freshness ?? { status: "unknown", staleTickers: [], undatedTickers: [] };
  const staleTickers = sourceFreshness.staleTickers.filter(ticker => tickers.has(ticker));
  const undatedTickers = sourceFreshness.undatedTickers.filter(ticker => tickers.has(ticker));
  const scopedFreshnessStatus = positions.length === 0 ? sourceFreshness.status
    : staleTickers.length > 0 || positions.some(position => position.freshness.status === "stale") ? "stale"
    : undatedTickers.length > 0 || positions.some(position => position.freshness.status === "unknown") ? "unknown"
    : "fresh";
  const whatChanged = positions.flatMap(position => {
    const decision = position.decisionV2;
    if (!decision || (decision.transition === "unchanged" &&
      (decision.previousAction === null || decision.previousAction === decision.action))) return [];
    return [{
      ticker: position.portfolio.ticker,
      previousAction: decision.previousAction,
      action: decision.action,
      transition: decision.transition,
      asOfDate: decision.asOfDate,
      reasons: [...decision.gatesTriggered, ...(decision.addBlockers ?? []), ...decision.reviewTriggers.map(trigger => trigger.condition)],
    }];
  });
  const riskV2 = report.portfolioRiskV2 ? {
    ...report.portfolioRiskV2,
    incompleteTickers: report.portfolioRiskV2.incompleteTickers.filter(ticker => tickers.has(ticker)),
    correlations: report.portfolioRiskV2.correlations.filter(item => tickers.has(item.tickerA) && tickers.has(item.tickerB)),
    clusters: report.portfolioRiskV2.clusters.filter(item => item.tickers.some(ticker => tickers.has(ticker))),
    positions: report.portfolioRiskV2.positions.filter(item => tickers.has(item.ticker)),
  } : null;
  const accountingV2 = report.accountingV2 ? {
    ...report.accountingV2,
    positions: report.accountingV2.positions.filter(item => tickers.has(item.ticker)),
  } : null;
  const completeness = report.completeness ?? {
    positionCount: report.positions.length,
    pricedPositions: report.positions.length,
    unpricedPositions: 0,
    datedYahooPositions: report.positions.length,
    positionsWithoutBrackets: [],
  };
  const scopedReport: Record<string, unknown> = {
    generatedAt: report.generatedAt,
    freshness: {
      ...sourceFreshness,
      status: scopedFreshnessStatus,
      staleTickers,
      undatedTickers,
    },
    positions: positions.map(slimPositionForAi),
    actionQueue: actionQueue.filter(item => tickers.has(item.ticker)).slice(0,5),
    currencies: report.currencies ?? [],
    combinedPortfolio: combined ? {
      ...combined,
      positions: combined.positions.filter(item => tickers.has(item.ticker)),
    } : null,
    combinedPerformance: report.combinedPerformance ?? null,
    combinedConcentration: (report.combinedConcentration ?? []).filter(item => tickers.has(item.ticker)),
    combinedRisk: report.combinedRisk ?? null,
    risk: report.risk ?? [],
    concentration: (report.concentration ?? []).filter(item => tickers.has(item.ticker)),
    portfolioRiskV2: riskV2,
    portfolioRiskV2ActionQueue: (report.portfolioRiskV2ActionQueue ?? []).filter(item => tickers.has(item.ticker)).slice(0,5),
    accountingV2,
    completeness: {
      positionCount: positions.length,
      pricedPositions: positions.filter(position => position.portfolio.marketPrice !== null).length,
      unpricedPositions: positions.filter(position => position.portfolio.marketPrice === null).length,
      datedYahooPositions: positions.filter(position => position.source === "yahoo" && position.asOf !== null).length,
      positionsWithoutBrackets: completeness.positionsWithoutBrackets.filter(ticker => tickers.has(ticker)),
    },
  };
  const newsContext = filterNews(options.newsContext, tickers);
  const newsDecision = options.newsDecision ? {
    ...options.newsDecision,
    positions: options.newsDecision.positions.filter(item => tickers.has(item.ticker)),
  } : null;
  const positionScenarios = (options.positionScenarios ?? []).filter(item => tickers.has(item.ticker));
  const limitations: string[] = [];
  if (route.intent === "opportunity") limitations.push("Daily Losers discovery results are not included in this portfolio report. Do not infer or label a holding as a fresh opportunity.");
  if (route.intent === "what_changed" && whatChanged.length === 0) limitations.push("No prior decision transition is available for the selected positions; do not invent a change.");
  if (!selectedTickers.length) limitations.push("No eligible position or action-queue item was available for this question.");
  return { route, scope: route.ticker ? "position" : "portfolio", report: scopedReport, newsContext, newsDecision, positionScenarios, whatChanged, limitations };
}

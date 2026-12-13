import { calculatePortfolio, type CashInput, type Currency, type PortfolioCalculation, type PositionInput, type TradeInput } from "./portfolio";
import { amountInMyr, calculateCombinedPortfolio, type CombinedPortfolioSummary } from "./combined-portfolio";
import { calculatePortfolioRisk, type CurrencyRiskResult, type RiskScenario } from "./portfolio-risk";
import { calculatePositionSizing, type PositionSizingResult } from "./position-sizing";
import { advisePosition, type ManagementAdvice } from "./management";
import type { BracketResult } from "./brackets";
import type { BracketV2Result } from "./brackets-v2";
import { describeTrailingStopSource } from "./trailing";
import { calculateStopProtectionReview, type StopProtectionReview } from "./stop-protection";
import type { IndicatorSnapshot } from "./indicators";
import { assessMarketFreshness, type MarketFreshness } from "./freshness";
import { calculateExitPlan, calculateAutomaticExitPolicy, type ExitPlan } from "./exit-plan";
import { assessPositionEvidence, type PositionEvidenceAssessment } from "./evidence";
import { defaultInstrumentConfig, type InstrumentConfig } from "./instrument-config";
import type { IndicatorSnapshotV2 } from "./indicators-v2";
import type { RegimeAssessment } from "./regime";
import type { V2FeatureSet } from "./features";
import type { DecisionV2, DecisionQueueItem } from "./decision/types";
import type { PortfolioRiskV2Result } from "./portfolio-risk-v2";
import type { ReturnMetricV2 } from "./accounting-v2";
import type { ResearchArtifact } from "./research-artifact";

export interface TrailingReportData {
  highestClose: number;
  highWatermarkDate: string;
  chandelierCandidate: number | null;
  effectiveStop: number | null;
  technicalStop?: number | null;
  previousStop?: number | null;
  stopSource?: string;
  atrMultiplier: number;
  resetReason: "new_position" | "added_shares" | "cost_basis_changed" | "split_adjusted" | null;
}

export interface TrailingV2ReportData {
  highestHigh: number;
  highWatermarkHighDate: string;
  watermarkMode: "close" | "high";
  watermarkValue: number;
  candidateChandelier: number | null;
  effectiveStop: number | null;
  previousStop: number | null;
  atrMultiplier: number | null;
  lotProtectiveStop: number | null;
  timeStopAdvisory: boolean;
  intradayStopBreachPossible: boolean;
  resetReason: "new_position" | "added_shares" | "cost_basis_changed" | "split_adjusted" | null;
}

export interface ComputeReportPosition extends PositionInput {
  name?: string;
  assetType: "equity" | "etf" | "mmf";
  source: "yahoo" | "cache" | "manual" | "unavailable";
  fetchStatus?: "succeeded" | "failed" | "not_attempted";
  volatilityClass?: "low" | "normal" | "high";
  asOf: string | null;
  exchangeTimezone: string | null;
  bracket: BracketResult;
  bracketV2?: BracketV2Result | null;
  trailingV2?: TrailingV2ReportData | null;
  /** V2 structural levels are active only for mature, valid-history positions. */
  levelsAuthority?: "v1" | "v2";
  indicators: IndicatorSnapshot | null;
  trailing?: TrailingReportData | null;
  tp1AlreadyFilled?: boolean;
  instrumentConfig?: InstrumentConfig | null;
  indicatorsV2?: IndicatorSnapshotV2 | null;
  regime?: RegimeAssessment | null;
  benchmarkSymbol?: string | null;
  benchmarkAsOf?: string | null;
  featuresV2?: V2FeatureSet | null;
}

export function v2BracketAsLegacy(
  base: BracketResult,
  v2: BracketV2Result,
  last: number | null,
  trailing: TrailingV2ReportData | null,
  averageCost: number,
): BracketResult {
  const structuralStop = v2.stopLoss;
  const stopCandidates = [structuralStop, trailing?.effectiveStop ?? null]
    .filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);
  const stopLoss = stopCandidates.length ? Math.max(...stopCandidates) : null;
  const risk = last !== null && stopLoss !== null && Number.isFinite(last) && last > stopLoss
    ? last - stopLoss : null;
  const riskReward1 = risk !== null && v2.takeProfit1 !== null && v2.takeProfit1 > last!
    ? (v2.takeProfit1 - last!) / risk : null;
  const riskReward2 = risk !== null && v2.takeProfit2 !== null && v2.takeProfit2 > last!
    ? (v2.takeProfit2 - last!) / risk : null;
  const status: BracketResult["status"] = v2.status === "cash_equivalent" ? "cash_equivalent"
    : v2.status === "insufficient_data" ? "insufficient_data"
    : v2.status === "no_valid_bracket" ? "no_valid_bracket"
    : v2.status === "no_clean_target" ? (stopLoss !== null && last !== null && last <= stopLoss ? "stop_breached" : "weak_reward_risk")
    : stopLoss !== null && last !== null && last <= stopLoss ? "stop_breached"
    : riskReward1 !== null && riskReward1 < 1 ? "weak_reward_risk" : "ready";
  const pct = (value: number | null, baseValue: number): number | null =>
    value !== null && baseValue > 0 ? ((value / baseValue) - 1) * 100 : null;
  const targetMethod = v2.targetMethod ?? (v2.status === "no_clean_target" ? "no_clean_target" : "risk_multiple");
  return {
    ...base,
    levelSource: "structural",
    status,
    stopLoss,
    takeProfit1: v2.takeProfit1,
    takeProfit2: v2.takeProfit2,
    riskReward1,
    riskReward2,
    support: v2.recentHigherLow ?? base.support,
    resistance: v2.resistanceCandidates[0] ?? null,
    stopPctFromLast: last !== null ? pct(stopLoss, last) : null,
    takeProfit1PctFromLast: last !== null ? pct(v2.takeProfit1, last) : null,
    takeProfit2PctFromLast: last !== null ? pct(v2.takeProfit2, last) : null,
    stopPctFromAverageCost: pct(stopLoss, averageCost),
    profitLockLevel: null,
    profitLockGainPerShare: null,
    profitLockPctFromLast: null,
    takeProfit1PctFromAverageCost: pct(v2.takeProfit1, averageCost),
    takeProfit2PctFromAverageCost: pct(v2.takeProfit2, averageCost),
    note: v2.note + " V2 structural levels and its ratcheted high-watermark stop are authoritative for this mature position." + (status === "stop_breached" ? " The latest daily close is at or below the effective stop; the stop is breached." : ""),
    targetMethod,
    takeProfit1Method: targetMethod,
    takeProfit1Reference: v2.resistanceCandidates[0] ?? null,
    takeProfit2Method: v2.target2Method ?? targetMethod,
    takeProfit2Reference: v2.resistanceCandidates[1] ?? null,
  };
}

export interface ComputeReportInput {
  positions: ComputeReportPosition[];
  cash: CashInput[];
  trades?: TradeInput[];
  generatedAt?: string;
  /** Fresh USD/MYR rate used only for portfolio-level MYR aggregation. */
  usdMyrRate?: number | null;
}

export interface ComputedReportPosition {
  name: string;
  portfolio: PortfolioCalculation["positions"][number];
  assetType: ComputeReportPosition["assetType"];
  sellable: boolean;
  instrumentConfig: InstrumentConfig;
  indicatorsV2: IndicatorSnapshotV2 | null;
  regime: RegimeAssessment | null;
  benchmarkSymbol: string | null;
  benchmarkAsOf: string | null;
  featuresV2: V2FeatureSet | null;
  decisionV2: DecisionV2 | null;
  /** Deterministic, serialisable evidence record shared by the detail UI and AI context. */
  researchArtifact?: ResearchArtifact | null;
  source: ComputeReportPosition["source"];
  asOf: string | null;
  freshness: MarketFreshness;
  bracket: BracketResult;
  bracketV2: BracketV2Result | null;
  trailingV2: TrailingV2ReportData | null;
  levelsAuthority: "v1" | "v2";
  indicators: IndicatorSnapshot | null;
  trailing: TrailingReportData | null;
  stopProtection: StopProtectionReview;
  management: ManagementAdvice;
  evidence: PositionEvidenceAssessment;
  exitPlan?: ExitPlan | null;
  sizing?: PositionSizingResult | null;
}

export interface CombinedPortfolioPerformance {
  currency: "MYR";
  costBasisMyr: number | null;
  unrealizedPnlMyr: number | null;
  unrealizedReturnPct: number | null;
  realizedPnlKnownMyr: number | null;
  realizedPnlComplete: boolean;
}
export interface AccountingV2PositionReport {
  ticker: string;
  currency: Currency;
  fifoQuantityReconciled: boolean;
  fifoRealizedPnlNative: number | null;
  fifoUnrealizedPnlNative: number | null;
  fifoTotalReturnPnlNative: number | null;
  dividendGrossNative: number;
  dividendTaxNative: number;
  dividendIncomeNative: number;
  splitAdjustedTradeCount: number;
  fxEffectAvailable: boolean;
  realizedPriceEffectMyr: number | null;
  realizedFxEffectMyr: number | null;
  realizedSellFeesMyr: number | null;
  unrealizedPriceEffectMyr: number | null;
  unrealizedFxEffectMyr: number | null;
  totalPriceEffectMyr: number | null;
  totalFxEffectMyr: number | null;
  notes: string[];
}
export interface AccountingV2CurrencyPerformance {
  currency: Currency;
  twr: ReturnMetricV2;
  xirr: ReturnMetricV2;
  dividendIncomeNative: number;
}
export interface AccountingV2Report {
  positions: AccountingV2PositionReport[];
  performanceByCurrency: AccountingV2CurrencyPerformance[];
  notes: string[];
}
export interface ComputedReport {
  generatedAt: string;
  freshness: { status: "fresh" | "stale" | "unknown"; staleTickers: string[]; undatedTickers: string[] };
  positions: ComputedReportPosition[];
  actionQueue: DecisionQueueItem[];
  currencies: PortfolioCalculation["currencies"];
  combinedPortfolio: CombinedPortfolioSummary;
  combinedPerformance: CombinedPortfolioPerformance | null;
  combinedConcentration: Array<{ ticker: string; currency: Currency; weightPct: number }>;
  combinedRisk: RiskScenario | null;
  risk: CurrencyRiskResult[];
  concentration: Array<{ ticker: string; currency: Currency; weightPct: number }>;
  /** Optional historical risk analytics, populated by the Worker after cached market data is assembled. */
  portfolioRiskV2?: PortfolioRiskV2Result | null;
  /** Separate V2 risk-contribution ranking; it is shown alongside, not instead of, the decision attention queue. */
  portfolioRiskV2ActionQueue?: DecisionQueueItem[] | null;
  /** Per-currency return and FIFO accounting diagnostics; average-cost fields remain primary. */
  accountingV2?: AccountingV2Report | null;
  completeness: {
    positionCount: number;
    pricedPositions: number;
    unpricedPositions: number;
    datedYahooPositions: number;
    positionsWithoutBrackets: string[];
  };
}

/**
 * Deterministic report composition. Market fetching and D1 persistence stay at
 * the edge; this pure function combines their validated inputs into one
 * structured report. Trading values remain native; portfolio-wide metrics use a validated MYR basis.
 */
export function computeReport(input: ComputeReportInput): ComputedReport {
  const portfolio = calculatePortfolio(
    input.positions.map(({ ticker, currency, qty, avgCost, marketPrice }) => ({ ticker, currency, qty, avgCost, marketPrice })),
    input.cash,
    input.trades ?? [],
  );
  const combinedPortfolio = calculateCombinedPortfolio(
    portfolio.positions.map(position => ({ ticker: position.ticker, currency: position.currency, marketValue: position.quantity === 0 ? 0 : position.marketValue })),
    input.cash,
    input.usdMyrRate ?? null,
  );
  const combinedWeightByTicker = new Map(combinedPortfolio.positions.map(position => [position.ticker, position.weightPct]));
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const now = new Date(generatedAt);
  const byTicker = new Map(input.positions.map(position => [position.ticker, position]));
  const positions: ComputedReportPosition[] = portfolio.positions.map(result => {
    const source = byTicker.get(result.ticker)!;
    const instrumentConfig = source.instrumentConfig ?? defaultInstrumentConfig({
      ticker: source.ticker, assetType: source.assetType, currency: source.currency,
    });
    const indicators = source.indicators;
    const levelsAuthority = source.levelsAuthority === "v2" && source.bracketV2?.stopLoss !== null && source.bracketV2?.stopLoss !== undefined
      ? "v2" as const : "v1" as const;
    const activeTrailing: TrailingReportData | null = levelsAuthority === "v2" && source.trailingV2
      ? {
          highestClose: source.trailingV2.watermarkValue,
          highWatermarkDate: source.trailingV2.highWatermarkHighDate,
          chandelierCandidate: source.trailingV2.candidateChandelier,
          effectiveStop: source.trailingV2.effectiveStop,
          technicalStop: source.bracketV2?.stopLoss ?? null,
          previousStop: source.trailingV2.previousStop,
          atrMultiplier: source.trailingV2.atrMultiplier ?? 2.5,
          resetReason: source.trailingV2.resetReason,
        }
      : source.trailing ?? null;
    const baseBracket = levelsAuthority === "v2" && source.bracketV2
      ? v2BracketAsLegacy(source.bracket, source.bracketV2, source.marketPrice, source.trailingV2 ?? null, source.avgCost)
      : source.bracket;
    const trailing = activeTrailing;
    const analysisMode = indicators?.adaptive.mode ?? baseBracket.analysisMode;
    const barsAvailable = indicators?.barsAvailable ?? baseBracket.barsAvailable;
    // Under five valid bars, IPO-discovery levels are not validated stops.
    // A persisted trailing value has no independent/manual provenance field,
    // so it must not silently turn an unavailable bracket into risk coverage.
    const unvalidatedIpoStop = analysisMode === "ipo_early_stage" && (barsAvailable ?? 0) < 5;
    const effectiveStop = unvalidatedIpoStop ? null
      : trailing?.effectiveStop !== null && trailing?.effectiveStop !== undefined
        ? Math.max(baseBracket.stopLoss ?? 0, trailing.effectiveStop) || null : baseBracket.stopLoss;
    const risk = source.marketPrice !== null && effectiveStop !== null ? source.marketPrice - effectiveStop : null;
    const bracket: BracketResult = unvalidatedIpoStop
      ? { ...baseBracket, stopLoss: null, stopPctFromLast: null, stopPctFromAverageCost: null, riskReward1: null, riskReward2: null }
      : effectiveStop !== baseBracket.stopLoss && effectiveStop !== null
        ? { ...baseBracket, stopLoss: effectiveStop,
            stopPctFromLast: source.marketPrice ? ((effectiveStop / source.marketPrice) - 1) * 100 : null,
            stopPctFromAverageCost: source.avgCost > 0 ? ((effectiveStop / source.avgCost) - 1) * 100 : null,
            riskReward1: risk !== null && risk > 0 && baseBracket.takeProfit1 !== null ? (baseBracket.takeProfit1 - source.marketPrice!) / risk : baseBracket.riskReward1,
            riskReward2: risk !== null && risk > 0 && baseBracket.takeProfit2 !== null ? (baseBracket.takeProfit2 - source.marketPrice!) / risk : baseBracket.riskReward2,
            ...(risk !== null && risk > 0 && baseBracket.takeProfit1 !== null && baseBracket.takeProfit1 > source.marketPrice!
              ? {
                  status: ((baseBracket.takeProfit1 - source.marketPrice!) / risk) < 1 ? "weak_reward_risk" as const : "ready" as const,
                  note: ((baseBracket.takeProfit1 - source.marketPrice!) / risk) < 1
                    ? "TP1 remains below the 1.0R minimum against the final effective stop. " + baseBracket.note
                    : "The final effective stop provides at least 1.0R to TP1; reward/risk and bracket status are aligned.",
                }
              : {}),
          } : baseBracket;
    const freshness = source.assetType === "mmf"
      ? { status: "not_applicable" as const, ageCalendarDays: null, missedTradingSessions: null, exchangeTimezone: source.exchangeTimezone }
      : assessMarketFreshness(source.asOf, source.exchangeTimezone, now);
    const evidence = assessPositionEvidence({
      barsAvailable: indicators?.barsAvailable ?? baseBracket.barsAvailable ?? 0,
      atr: indicators?.adaptive.atr ?? indicators?.atr14 ?? null,
      currentPrice: source.marketPrice,
      stopLoss: bracket.stopLoss,
      takeProfit1: bracket.takeProfit1,
      takeProfit2: bracket.takeProfit2,
      signal: indicators?.signal.label ?? null,
      trendSignal: indicators?.adaptive.trend?.label ?? indicators?.signal.label ?? null,
      trendBasis: indicators?.adaptive.trend?.status ?? (indicators?.signal.label ? "standard" : "pending"),
      rsi: indicators?.adaptive.rsi ?? indicators?.rsi14 ?? null,
      freshness: freshness.status,
      bracketStatus: bracket.status,
      bracketNote: bracket.note,
      assessedAt: generatedAt,
      source: source.source,
      asOf: source.asOf,
      assetType: source.assetType,
      fetchStatus: source.fetchStatus,
    });
    const management = advisePosition({
      assetType: source.assetType,
      quantity: source.qty,
      averageCost: source.avgCost,
      last: source.marketPrice,
      atr14: indicators?.adaptive.atr ?? indicators?.atr14 ?? null,
      stopLoss: bracket.stopLoss,
      takeProfit1: bracket.takeProfit1,
      takeProfit2: bracket.takeProfit2,
      stopAboveCost: bracket.stopLoss !== null && bracket.stopLoss > source.avgCost,
      bracketStatus: bracket.status,
      signal: indicators?.signal.label ?? null,
      rsi14: indicators?.adaptive.rsi ?? indicators?.rsi14 ?? null,
      analysisMode: indicators?.adaptive.mode ?? bracket.analysisMode,
      confidence: indicators?.adaptive.confidence ?? bracket.confidence,
      barsAvailable: indicators?.barsAvailable ?? bracket.barsAvailable,
      atrPeriod: indicators?.adaptive.atrPeriod ?? bracket.atrPeriod,
      rsiPeriod: indicators?.adaptive.rsiPeriod ?? null,
      swingPeriod: indicators?.adaptive.swingPeriod ?? bracket.swingPeriod,
      anchoredVwap: indicators?.adaptive.anchoredVwap ?? null,
      aboveVwapSessions: indicators?.adaptive.aboveVwapSessions ?? null,
      higherSwingLow: indicators?.adaptive.higherSwingLow ?? null,
    });
    return {
      name: source.name ?? source.ticker,
      portfolio: result,
      assetType: source.assetType,
      sellable: instrumentConfig.sellable,
      instrumentConfig,
      indicatorsV2: source.indicatorsV2 ?? null,
      regime: source.regime ?? null,
      benchmarkSymbol: source.benchmarkSymbol ?? null,
      benchmarkAsOf: source.benchmarkAsOf ?? null,
      featuresV2: source.featuresV2 ?? null,
      decisionV2: null,
      source: source.source,
      asOf: source.asOf,
      freshness,
      bracket,
      bracketV2: source.bracketV2 ?? null,
      trailingV2: source.trailingV2 ?? null,
      levelsAuthority,
      indicators,
      trailing: trailing ? { ...trailing, stopSource: describeTrailingStopSource({ effectiveStop: trailing.effectiveStop, technicalStop: trailing.technicalStop ?? null, chandelierCandidate: trailing.chandelierCandidate ?? null, previousStop: trailing.previousStop ?? null, analysisMode, barsAvailable: barsAvailable ?? null, confidence: indicators?.adaptive.confidence ?? baseBracket.confidence }) } : null,
      stopProtection: calculateStopProtectionReview({ currentPrice: source.marketPrice, gainLockFloor: bracket.profitLockLevel, effectiveStop: bracket.stopLoss, quantity: result.quantity }),
      management,
      evidence,
      exitPlan: source.assetType === "mmf" || !instrumentConfig.sellable ? null : (() => {
        const allocationAtr = indicators?.adaptive.atr ?? indicators?.atr14 ?? null;
        const allocationPrice = result.marketPrice;
        const allocationAtrPct = allocationAtr !== null && allocationPrice !== null && allocationPrice > 0
          ? (allocationAtr / allocationPrice) * 100 : null;
        // TP1 sizing uses measured ATR%, never the manually stored vol_class field.
        const allocationVolatility = levelsAuthority === "v2" && source.bracketV2?.volatilityClass
          ? source.bracketV2.volatilityClass
          : allocationAtrPct === null ? null
            : allocationAtrPct < 2 ? "low" as const
            : allocationAtrPct <= 5 ? "normal" as const : "high" as const;
        const policy = allocationVolatility === null ? null : calculateAutomaticExitPolicy({
          ticker: source.ticker, assetType: source.assetType, currency: source.currency, quantity: result.quantity,
          volatilityClass: allocationVolatility,
          confidence: indicators?.adaptive.confidence ?? bracket.confidence,
          maturityStage: indicators?.adaptive.maturityStage ?? bracket.maturityStage,
          riskReward1: bracket.riskReward1, riskReward2: bracket.riskReward2,
          tp1Filled: source.tp1AlreadyFilled,
          instrumentConfig,
        });
        return calculateExitPlan({
          quantity: result.quantity,
          policy,
          policySource: policy ? "automatic" : undefined,
          tp1Price: bracket.takeProfit1,
          tp2Price: bracket.takeProfit2,
          stopPrice: bracket.stopLoss,
          currentPrice: result.marketPrice,
          priceIsFresh: source.asOf !== null && (source.source === "yahoo" || source.source === "cache") && assessMarketFreshness(source.asOf, source.exchangeTimezone, now).status === "fresh",
          sellable: instrumentConfig.sellable,
          averageCost: source.avgCost,
          currency: source.currency,
          assetType: source.assetType === "etf" ? "etf" : "equity",
          usdMyrRate: input.usdMyrRate ?? null,
        });
      })(),
    };
  });
  const risk = calculatePortfolioRisk(
    positions.map(position => ({
      ticker: position.portfolio.ticker,
      currency: position.portfolio.currency,
      assetType: position.assetType,
      quantity: position.portfolio.quantity,
      averageCost: position.portfolio.averageCost,
      stopLoss: position.bracket.stopLoss,
      currentPrice: position.portfolio.marketPrice,
      provisional: position.bracket.analysisMode !== "standard",
    })),
    portfolio.currencies.map(currency => ({ currency: currency.currency, totalValue: currency.totalValue })),
  ).currencies;
  const combinedRisk = combinedPortfolio.valuationComplete && combinedPortfolio.totalValueMyr !== null
    ? calculatePortfolioRisk(
        positions.map(position => ({
          ticker: position.portfolio.ticker,
          currency: "MYR" as const,
          assetType: position.assetType,
          quantity: position.portfolio.quantity,
          averageCost: amountInMyr(position.portfolio.averageCost, position.portfolio.currency, input.usdMyrRate ?? null) ?? Number.NaN,
          stopLoss: position.bracket.stopLoss === null ? null : amountInMyr(position.bracket.stopLoss, position.portfolio.currency, input.usdMyrRate ?? null),
          currentPrice: position.portfolio.marketPrice === null ? null : amountInMyr(position.portfolio.marketPrice, position.portfolio.currency, input.usdMyrRate ?? null),
          provisional: position.bracket.analysisMode !== "standard",
        })),
        [{ currency: "MYR" as const, totalValue: combinedPortfolio.totalValueMyr }],
      ).currencies[0] ?? null
    : null;
  const sizing = calculatePositionSizing(
    positions.map(position => ({
      ticker: position.portfolio.ticker,
      currency: position.portfolio.currency,
      assetType: position.assetType,
      quantity: position.portfolio.quantity,
      currentPrice: position.portfolio.marketPrice,
      stopLoss: position.bracket.stopLoss,
      marketDataFresh: position.freshness.status === "fresh",
      analysisMode: position.indicators?.adaptive.mode ?? position.bracket.analysisMode,
      confidence: position.indicators?.adaptive.confidence ?? position.bracket.confidence,
    })),
    portfolio.currencies.map(currency => ({
      currency: currency.currency,
      totalValue: currency.totalValue,
      availableCash: currency.cash,
    })),
    {
      // No symbol-specific fractional increment is assumed without broker confirmation.
      lotSize: position => position.currency === "MYR" ? 100 : 1,
      combinedPortfolio: {
        totalValueMyr: combinedPortfolio.totalValueMyr,
        cashValueMyr: combinedPortfolio.cashValueMyr,
        usdMyrRate: combinedPortfolio.usdMyrRate,
        valuationComplete: combinedPortfolio.valuationComplete,
      },
    },
  );
  const sizingByTicker = new Map(sizing.map(item => [item.ticker, item]));
  const sizedPositions = positions.map(position => ({
    ...position,
    sizing: sizingByTicker.get(position.portfolio.ticker) ?? null,
  }));
  const concentration = positions.flatMap(position => {
    const weightPct = position.portfolio.weightPct;
    return weightPct !== null && weightPct > 25
      ? [{ ticker: position.portfolio.ticker, currency: position.portfolio.currency, weightPct }]
      : [];
  });
  const combinedPerformance: CombinedPortfolioPerformance | null = combinedPortfolio.valuationComplete
    ? (() => {
        const toSignedMyr = (amount: number, currency: Currency): number | null => {
          if (!Number.isFinite(amount)) return null;
          if (currency === "MYR") return amount;
          const rate = input.usdMyrRate;
          return rate !== null && rate !== undefined && Number.isFinite(rate) && rate > 0 && rate <= 100
            ? amount * rate : null;
        };
        const costBases = positions.map(position => amountInMyr(
          position.portfolio.costBasis, position.portfolio.currency, input.usdMyrRate ?? null,
        ));
        const unrealized = positions.map(position => position.portfolio.quantity === 0 ? 0 :
          position.portfolio.unrealizedPnl === null ? null :
            toSignedMyr(position.portfolio.unrealizedPnl, position.portfolio.currency));
        const realizedKnown = positions.map(position => position.portfolio.realizedPnl === null ? null :
          toSignedMyr(position.portfolio.realizedPnl, position.portfolio.currency));
        const costBasisMyr = costBases.every(value => value !== null)
          ? (costBases as number[]).reduce((sum, value) => sum + value, 0) : null;
        const unrealizedPnlMyr = unrealized.every(value => value !== null)
          ? (unrealized as number[]).reduce((sum, value) => sum + value, 0) : null;
        const realizedPnlKnownMyr = realizedKnown.every(value => value !== undefined)
          ? realizedKnown.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
        return {
          currency: "MYR" as const,
          costBasisMyr,
          unrealizedPnlMyr,
          unrealizedReturnPct: costBasisMyr !== null && costBasisMyr > 0 && unrealizedPnlMyr !== null
            ? unrealizedPnlMyr / costBasisMyr * 100 : null,
          realizedPnlKnownMyr,
          realizedPnlComplete: positions.filter(position => position.portfolio.quantity > 0)
            .every(position => position.portfolio.realizedHistoryComplete),
        };
      })()
    : null;
  const combinedConcentration = positions.flatMap(position => {
    const weightPct = combinedWeightByTicker.get(position.portfolio.ticker) ?? null;
    return weightPct !== null && weightPct > 25
      ? [{ ticker: position.portfolio.ticker, currency: position.portfolio.currency, weightPct }]
      : [];
  });
  return {
    generatedAt,
    freshness: {
      status: positions.some(p => p.freshness.status === "stale") ? "stale"
        : positions.some(p => p.assetType !== "mmf" && p.freshness.status === "fresh") ? "fresh" : "unknown",
      staleTickers: positions.filter(p => p.freshness.status === "stale").map(p => p.portfolio.ticker),
      undatedTickers: positions.filter(p => p.assetType !== "mmf" && p.freshness.status === "unknown").map(p => p.portfolio.ticker),
    },
    positions: sizedPositions,
    actionQueue: [],
    currencies: portfolio.currencies,
    combinedPortfolio,
    combinedPerformance,
    combinedConcentration,
    combinedRisk,
    risk,
    concentration,
    completeness: {
      positionCount: positions.length,
      pricedPositions: portfolio.positions.filter(position => position.marketValue !== null).length,
      unpricedPositions: portfolio.positions.filter(position => position.marketValue === null).length,
      datedYahooPositions: positions.filter(position => (position.source === "yahoo" || position.source === "cache") && position.asOf !== null).length,
      positionsWithoutBrackets: positions.filter(position =>
        position.assetType !== "mmf" && position.bracket.stopLoss === null
      ).map(position => position.portfolio.ticker),
    },
  };
}

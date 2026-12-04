import { calculatePortfolio, type CashInput, type Currency, type PortfolioCalculation, type PositionInput, type TradeInput } from "./portfolio";
import { amountInMyr, calculateCombinedPortfolio, type CombinedPortfolioSummary } from "./combined-portfolio";
import { calculatePortfolioRisk, type CurrencyRiskResult, type RiskScenario } from "./portfolio-risk";
import { calculatePositionSizing, type PositionSizingResult } from "./position-sizing";
import { advisePosition, type ManagementAdvice } from "./management";
import type { BracketResult } from "./brackets";
import { describeTrailingStopSource } from "./trailing";
import { calculateStopProtectionReview, type StopProtectionReview } from "./stop-protection";
import type { IndicatorSnapshot } from "./indicators";
import { assessMarketFreshness, type MarketFreshness } from "./freshness";
import { calculateExitPlan, calculateAutomaticExitPolicy, calculateAutomaticExitPolicyV2, type ExitPlan } from "./exit-plan";
import { assessPositionEvidence, type PositionEvidenceAssessment } from "./evidence";
import { defaultInstrumentConfig, type InstrumentConfig } from "./instrument-config";
import type { IndicatorSnapshotV2 } from "./indicators-v2";
import type { RegimeAssessment } from "./regime";
import type { V2FeatureSet } from "./features";
import type { BracketV2Result } from "./brackets-v2";
import type { VolatilityClassV2, VolatilityClassification } from "./volatility";
import type { TrailingStateV2, TrailingUpdateV2 } from "./trailing";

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

export interface TrailingReportDataV2 {
  state: TrailingStateV2 | null;
  resetReason: TrailingUpdateV2["resetReason"];
  effectiveStop: number | null;
  candidateChandelier: number | null;
  previousStop: number | null;
  oneRReached: boolean;
  onePointFiveRReached: boolean;
  breakevenFloor: number | null;
  stalledPosition: boolean;
}

export interface ComputeReportPosition extends PositionInput {
  name?: string;
  assetType: "equity" | "etf" | "mmf";
  source: "yahoo" | "cache" | "manual" | "unavailable";
  volatilityClass?: "low" | "normal" | "high";
  asOf: string | null;
  exchangeTimezone: string | null;
  bracket: BracketResult;
  indicators: IndicatorSnapshot | null;
  trailing?: TrailingReportData | null;
  tp1AlreadyFilled?: boolean;
  instrumentConfig?: InstrumentConfig | null;
  indicatorsV2?: IndicatorSnapshotV2 | null;
  regime?: RegimeAssessment | null;
  benchmarkSymbol?: string | null;
  benchmarkAsOf?: string | null;
  featuresV2?: V2FeatureSet | null;
  bracketV2?: BracketV2Result | null;
  volatilityClassV2?: VolatilityClassV2 | null;
  volatilityV2?: VolatilityClassification | null;
  trailingV2?: TrailingReportDataV2 | null;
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
  source: ComputeReportPosition["source"];
  asOf: string | null;
  freshness: MarketFreshness;
  bracket: BracketResult;
  indicators: IndicatorSnapshot | null;
  trailing: TrailingReportData | null;
  stopProtection: StopProtectionReview;
  management: ManagementAdvice;
  evidence: PositionEvidenceAssessment;
  exitPlan?: ExitPlan | null;
  sizing?: PositionSizingResult | null;
  bracketV2: BracketV2Result | null;
  volatilityClassV2: VolatilityClassV2 | null;
  volatilityV2: VolatilityClassification | null;
  trailingV2: TrailingReportDataV2 | null;
  exitPlanV2: ExitPlan | null;
  sizingV2?: PositionSizingResult | null;
}

export interface CombinedPortfolioPerformance {
  currency: "MYR";
  costBasisMyr: number | null;
  unrealizedPnlMyr: number | null;
  unrealizedReturnPct: number | null;
  realizedPnlKnownMyr: number | null;
  realizedPnlComplete: boolean;
}
export interface ComputedReport {
  generatedAt: string;
  freshness: { status: "fresh" | "stale" | "unknown"; staleTickers: string[]; undatedTickers: string[] };
  positions: ComputedReportPosition[];
  currencies: PortfolioCalculation["currencies"];
  combinedPortfolio: CombinedPortfolioSummary;
  combinedPerformance: CombinedPortfolioPerformance | null;
  combinedConcentration: Array<{ ticker: string; currency: Currency; weightPct: number }>;
  combinedRisk: RiskScenario | null;
  risk: CurrencyRiskResult[];
  concentration: Array<{ ticker: string; currency: Currency; weightPct: number }>;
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
    const baseBracket = source.bracket;
    const trailing = source.trailing ?? null;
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
      bracketV2: source.bracketV2 ?? null,
      volatilityClassV2: source.volatilityClassV2 ?? null,
      volatilityV2: source.volatilityV2 ?? null,
      trailingV2: source.trailingV2 ?? null,
      source: source.source,
      asOf: source.asOf,
      freshness,
      bracket,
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
        const allocationVolatility = allocationAtrPct === null ? null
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
        });
      })(),
      exitPlanV2: source.assetType === "mmf" || !instrumentConfig.sellable || !source.bracketV2 || !source.volatilityClassV2
        ? null : (() => {
          const v2Stop = source.trailingV2?.effectiveStop ?? source.bracketV2!.stopLoss;
          const policy = calculateAutomaticExitPolicyV2({
            ticker: source.ticker, assetType: source.assetType, currency: source.currency, quantity: result.quantity,
            volatilityClassV2: source.volatilityClassV2!,
            confidence: indicators?.adaptive.confidence ?? bracket.confidence,
            maturityStage: indicators?.adaptive.maturityStage ?? bracket.maturityStage,
            riskReward1: source.bracketV2!.riskReward1, riskReward2: source.bracketV2!.riskReward2,
            distanceSma20AtrAtTp1: source.indicatorsV2?.distanceSma20Atr !== null &&
              source.indicatorsV2?.distanceSma20Atr !== undefined &&
              source.indicatorsV2?.atr14 !== null && source.indicatorsV2?.atr14 !== undefined &&
              source.bracketV2!.takeProfit1 !== null && result.marketPrice !== null && source.indicatorsV2.atr14 > 0
                ? source.indicatorsV2.distanceSma20Atr + (source.bracketV2!.takeProfit1 - result.marketPrice) / source.indicatorsV2.atr14
                : null,
            tp1Filled: source.tp1AlreadyFilled, instrumentConfig,
          });
          return calculateExitPlan({
            quantity: result.quantity, policy, policySource: policy ? "automatic" : undefined,
            tp1Price: source.bracketV2!.takeProfit1, tp2Price: source.bracketV2!.takeProfit2,
            stopPrice: v2Stop, currentPrice: result.marketPrice,
            priceIsFresh: source.asOf !== null && (source.source === "yahoo" || source.source === "cache") && assessMarketFreshness(source.asOf, source.exchangeTimezone, now).status === "fresh",
            sellable: instrumentConfig.sellable,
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
        usdMyrRate: combinedPortfolio.usdMyrRate,
        valuationComplete: combinedPortfolio.valuationComplete,
      },
    },
  );
  const sizingByTicker = new Map(sizing.map(item => [item.ticker, item]));
  const sizingV2 = calculatePositionSizing(
    positions.map(position => ({
      ticker: position.portfolio.ticker,
      currency: position.portfolio.currency,
      assetType: position.assetType,
      quantity: position.portfolio.quantity,
      currentPrice: position.portfolio.marketPrice,
      stopLoss: position.trailingV2?.effectiveStop ?? position.bracketV2?.stopLoss ?? null,
      marketDataFresh: position.freshness.status === "fresh",
      analysisMode: position.indicators?.adaptive.mode ?? position.bracket.analysisMode,
      confidence: position.indicators?.adaptive.confidence ?? position.bracket.confidence,
      volatilityClassV2: position.volatilityClassV2 ?? undefined,
    })),
    portfolio.currencies.map(currency => ({
      currency: currency.currency,
      totalValue: currency.totalValue,
      availableCash: currency.cash,
    })),
    {
      lotSize: position => position.currency === "MYR" ? 100 : 1,
      combinedPortfolio: {
        totalValueMyr: combinedPortfolio.totalValueMyr,
        usdMyrRate: combinedPortfolio.usdMyrRate,
        valuationComplete: combinedPortfolio.valuationComplete,
      },
    },
  );
  const sizingV2ByTicker = new Map(sizingV2.map(item => [item.ticker, item]));
  const sizedPositions = positions.map(position => {
    const rawSizingV2 = sizingV2ByTicker.get(position.portfolio.ticker) ?? null;
    const sizingV2 = rawSizingV2 && position.bracketV2?.addCandidateEligible !== true
      ? { ...rawSizingV2, recommendedAdditionalQuantity: 0,
          reason: "V2 ADD_CANDIDATE gate not met. Require at least 2R or 30 resolved samples with hit rate 10 percentage points above fee-adjusted break-even." }
      : rawSizingV2;
    return {
      ...position,
      sizing: sizingByTicker.get(position.portfolio.ticker) ?? null,
      sizingV2,
    };
  });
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

import { calculatePortfolio, type CashInput, type Currency, type PortfolioCalculation, type PositionInput, type TradeInput } from "./portfolio";
import { calculatePortfolioRisk, type CurrencyRiskResult } from "./portfolio-risk";
import { advisePosition, type ManagementAdvice } from "./management";
import type { BracketResult } from "./brackets";
import type { IndicatorSnapshot } from "./indicators";

export interface ComputeReportPosition extends PositionInput {
  assetType: "equity" | "etf" | "mmf";
  source: "yahoo" | "cache" | "manual" | "unavailable";
  asOf: string | null;
  bracket: BracketResult;
  indicators: IndicatorSnapshot | null;
}

export interface ComputeReportInput {
  positions: ComputeReportPosition[];
  cash: CashInput[];
  trades?: TradeInput[];
  generatedAt?: string;
}

export interface ComputedReportPosition {
  portfolio: PortfolioCalculation["positions"][number];
  assetType: ComputeReportPosition["assetType"];
  source: ComputeReportPosition["source"];
  asOf: string | null;
  bracket: BracketResult;
  indicators: IndicatorSnapshot | null;
  management: ManagementAdvice;
}

export interface ComputedReport {
  generatedAt: string;
  positions: ComputedReportPosition[];
  currencies: PortfolioCalculation["currencies"];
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
 * structured, native-currency report. It never combines USD and MYR.
 */
export function computeReport(input: ComputeReportInput): ComputedReport {
  const portfolio = calculatePortfolio(
    input.positions.map(({ ticker, currency, qty, avgCost, marketPrice }) => ({ ticker, currency, qty, avgCost, marketPrice })),
    input.cash,
    input.trades ?? [],
  );
  const byTicker = new Map(input.positions.map(position => [position.ticker, position]));
  const positions: ComputedReportPosition[] = portfolio.positions.map(result => {
    const source = byTicker.get(result.ticker)!;
    const indicators = source.indicators;
    const bracket = source.bracket;
    const management = advisePosition({
      assetType: source.assetType,
      quantity: source.qty,
      averageCost: source.avgCost,
      last: source.marketPrice,
      atr14: indicators?.atr14 ?? null,
      stopLoss: bracket.stopLoss,
      takeProfit1: bracket.takeProfit1,
      takeProfit2: bracket.takeProfit2,
      stopAboveCost: bracket.stopLoss !== null && bracket.stopLoss > source.avgCost,
      bracketStatus: bracket.status,
      signal: indicators?.signal.label ?? null,
      rsi14: indicators?.rsi14 ?? null,
    });
    return {
      portfolio: result,
      assetType: source.assetType,
      source: source.source,
      asOf: source.asOf,
      bracket,
      indicators,
      management,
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
    })),
    portfolio.currencies.map(currency => ({ currency: currency.currency, totalValue: currency.totalValue })),
  ).currencies;
  const concentration = positions.flatMap(position => {
    const weightPct = position.portfolio.weightPct;
    return weightPct !== null && weightPct > 25
      ? [{ ticker: position.portfolio.ticker, currency: position.portfolio.currency, weightPct }]
      : [];
  });
  return {
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    positions,
    currencies: portfolio.currencies,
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

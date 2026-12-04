export type SizingCurrency = "USD" | "MYR";
export type SizingConfidence = "standard" | "moderate" | "low" | "very_low";
export type SizingMode = "standard" | "limited_history" | "ipo_early_stage";

export interface PositionSizingInput {
  ticker: string;
  currency: SizingCurrency;
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  currentPrice: number | null;
  stopLoss: number | null;
  marketDataFresh: boolean;
  analysisMode: SizingMode;
  confidence: SizingConfidence;
}
export interface PositionSizingTotal {
  currency: SizingCurrency;
  totalValue: number | null;
  availableCash: number;
}
export interface PositionSizingResult {
  ticker: string;
  currency: SizingCurrency;
  status: "ready" | "over_budget" | "blocked";
  reason: string;
  riskBudget: number | null;
  currentStopExposure: number | null;
  perShareRisk: number | null;
  maximumQuantityByRisk: number | null;
  maximumQuantityByAllocation: number | null;
  maximumAllowedQuantity: number | null;
  maximumAdditionalQuantity: number | null;
  recommendedAdditionalQuantity: number | null;
  excessQuantity: number | null;
  cashRequired: number | null;
  confidenceFactor: number;
  provisional: boolean;
  riskCurrency: "USD" | "MYR";
}
export interface PositionSizingPolicy {
  perPositionRiskPct?: number;
  portfolioRiskCapPct?: number;
  maxPositionWeightPct?: number;
  lotSize?: (position: PositionSizingInput) => number;
  /** Broker minimum order notional for recommending an additional buy. */
  minimumOrderValue?: (position: PositionSizingInput) => number;
  /** When supplied, all risk and allocation limits use one complete MYR NAV. */
  combinedPortfolio?: { totalValueMyr: number | null; usdMyrRate: number | null; valuationComplete: boolean };
}
const roundDown = (value: number, lot: number) => Math.floor((value + 1e-10) / lot) * lot;
const valid = (value: number) => Number.isFinite(value);

/**
 * Read-only sizing reference. Defaults: 1% of native-currency NAV risk per
 * position, 5% aggregate current-price-to-stop exposure cap, and 25% maximum
 * position weight. These are explicit model assumptions, not user settings,
 * guaranteed losses, or instructions to place orders.
 */
export function calculatePositionSizing(
  positions: PositionSizingInput[],
  totals: PositionSizingTotal[],
  policy: PositionSizingPolicy = {},
): PositionSizingResult[] {
  const perPositionRiskPct = policy.perPositionRiskPct ?? 1;
  const portfolioRiskCapPct = policy.portfolioRiskCapPct ?? 5;
  const maxPositionWeightPct = policy.maxPositionWeightPct ?? 25;
  if (![perPositionRiskPct, portfolioRiskCapPct, maxPositionWeightPct].every(valid) ||
      perPositionRiskPct <= 0 || portfolioRiskCapPct <= 0 || maxPositionWeightPct <= 0 ||
      perPositionRiskPct > portfolioRiskCapPct || maxPositionWeightPct > 100) {
    throw new Error("Position-sizing policy percentages are invalid.");
  }
  for (const position of positions) {
    if (position.assetType !== "mmf" && (!valid(position.quantity) || position.quantity < 0)) {
      throw new Error(`Position quantity is invalid for ${position.ticker}.`);
    }
  }
  const results: PositionSizingResult[] = [];
  for (const currency of ["USD", "MYR"] as const) {
    const members = positions.filter(p => p.currency === currency && p.assetType !== "mmf" && p.quantity > 0);
    if (!members.length) continue;
    const total = totals.find(t => t.currency === currency);
    const nav = combinedMode ? (combined?.valuationComplete ? combined.totalValueMyr : null) : total?.totalValue ?? null;
    const cash = total?.availableCash ?? null;
    const incomplete = members.filter(p => !p.marketDataFresh || p.currentPrice === null ||
      !valid(p.currentPrice) || p.currentPrice <= 0 || p.stopLoss === null ||
      !valid(p.stopLoss) || p.stopLoss <= 0 || p.stopLoss >= p.currentPrice ||
      p.analysisMode === "ipo_early_stage");
    const exposures = new Map<string, number>();
    for (const p of members) {
      if (p.currentPrice !== null && p.stopLoss !== null && valid(p.currentPrice) &&
          valid(p.stopLoss) && p.currentPrice > p.stopLoss && p.quantity > 0) {
        exposures.set(p.ticker, (p.currentPrice - p.stopLoss) * p.quantity);
      }
    }
    const complete = nav !== null && valid(nav) && nav > 0 && cash !== null && valid(cash) && cash >= 0 &&
      incomplete.length === 0 && members.every(p => exposures.has(p.ticker));
    for (const p of members) {
      const provisional = p.analysisMode !== "standard";
      const confidenceFactor = p.confidence === "very_low" ? 0.25
        : p.confidence === "low" ? 0.5
        : p.confidence === "moderate" ? 0.75 : 1;
      const price = p.currentPrice;
      const stop = p.stopLoss;
      const perShareRisk = price !== null && stop !== null && price > stop ? price - stop : null;
      const currentStopExposure = exposures.get(p.ticker) ?? null;
      const blockReason = !complete
        ? "Sizing withheld: native-currency NAV, cash or a fresh valid stop for every holding is incomplete."
        : !p.marketDataFresh ? "Sizing withheld: market data is not fresh."
        : p.analysisMode === "ipo_early_stage" ? "Sizing withheld: fewer than five valid daily bars; no validated stop-risk distance."
        : perShareRisk === null ? "Sizing withheld: a valid stop below the current price is required."
        : null;
      if (blockReason || nav === null || cash === null || price === null || perShareRisk === null) {
        results.push({ticker:p.ticker,currency,status:"blocked",reason:blockReason??"Sizing inputs are incomplete.",
          riskBudget:null,currentStopExposure,perShareRisk,maximumQuantityByRisk:null,maximumQuantityByAllocation:null,
          maximumAllowedQuantity:null,maximumAdditionalQuantity:null,recommendedAdditionalQuantity:null,
          excessQuantity:null,cashRequired:null,confidenceFactor,provisional,riskCurrency:combinedMode?"MYR":currency});
        continue;
      }
      const totalCurrentExposure = [...exposures.values()].reduce((sum,value)=>sum+value,0);
      const portfolioBudgetRemaining = Math.max(0, nav * portfolioRiskCapPct / 100 - totalCurrentExposure);
      const riskBudget = nav * perPositionRiskPct / 100 * confidenceFactor;
      const lot = policy.lotSize?.(p) ?? (currency === "MYR" ? 100 : 1);
      if (!valid(lot) || lot <= 0) throw new Error("Position-sizing lot size must be positive.");
      const maximumQuantityByRisk = roundDown(riskBudget / perShareRisk, lot);
      const maximumQuantityByAllocation = roundDown((nav * maxPositionWeightPct / 100) / price, lot);
      const maximumAllowedQuantity = Math.min(maximumQuantityByRisk, maximumQuantityByAllocation);
      // Additional quantity must also respect the supported instrument lot.
      const maximumAdditionalByPosition = roundDown(Math.max(0, maximumAllowedQuantity - p.quantity), lot);
      // Divide remaining portfolio risk equally across currently open positions.
      // This prevents each holding from independently consuming the same budget.
      const portfolioAddBudget = portfolioBudgetRemaining / members.length;
      const maximumAdditionalByPortfolio = roundDown(portfolioAddBudget / perShareRiskBasis, lot);
      const maximumAdditionalQuantity = Math.min(maximumAdditionalByPosition, maximumAdditionalByPortfolio);
      const cashLimitedAdditional = roundDown(cash / price, lot);
      let recommendedAdditionalQuantity = Math.min(maximumAdditionalQuantity, cashLimitedAdditional);
      const minimumOrderValue = policy.minimumOrderValue?.(p) ?? 0;
      if (!valid(minimumOrderValue) || minimumOrderValue < 0) throw new Error("Position-sizing minimum order value must be non-negative.");
      const belowMinimumOrderValue = recommendedAdditionalQuantity > 0 && recommendedAdditionalQuantity * price + 1e-10 < minimumOrderValue;
      if (belowMinimumOrderValue) recommendedAdditionalQuantity = 0;
      const excessQuantity = Math.max(0, p.quantity - maximumAllowedQuantity);
      const cashRequired = recommendedAdditionalQuantity * price;
      const status = excessQuantity > 0 ? "over_budget" : "ready";
      results.push({ticker:p.ticker,currency,status,
        reason: provisional
          ? "Provisional short-history sizing: the per-position risk budget is reduced by the confidence factor. No purchase is suggested unless the full portfolio inputs are valid."
          : recommendedAdditionalQuantity === 0 && portfolioBudgetRemaining <= 0
            ? "No additional quantity: the aggregate portfolio stop-risk cap is already fully used."
            : belowMinimumOrderValue
              ? "No additional quantity: the calculated order value is below the broker minimum order amount."
              : recommendedAdditionalQuantity === 0 && cashLimitedAdditional === 0
                ? "No additional quantity: available cash is below the minimum lot cost."
                : "Risk-based maximum quantity is constrained by per-position risk, aggregate portfolio stop exposure, 25% concentration and available cash.",
        riskBudget,currentStopExposure,perShareRisk,maximumQuantityByRisk,maximumQuantityByAllocation,
        maximumAllowedQuantity,maximumAdditionalQuantity,recommendedAdditionalQuantity,excessQuantity,
        cashRequired,confidenceFactor,provisional,riskCurrency:combinedMode?"MYR":currency});
    }
  }
  return results;
}

import type { Currency } from "./portfolio";

export interface CombinedPortfolioPositionInput {
  ticker: string;
  currency: Currency;
  marketValue: number | null;
}
export interface CombinedPortfolioCashInput {
  currency: Currency;
  amount: number;
}
export interface CombinedPortfolioPositionValue {
  ticker: string;
  currency: Currency;
  marketValue: number | null;
  marketValueMyr: number | null;
  weightPct: number | null;
}
export interface CombinedPortfolioSummary {
  currency: "MYR";
  usdMyrRate: number | null;
  fxAvailable: boolean;
  valuationComplete: boolean;
  investedValueMyr: number | null;
  cashValueMyr: number | null;
  totalValueMyr: number | null;
  cashWeightPct: number | null;
  positions: CombinedPortfolioPositionValue[];
}

// Cash movements are signed; negative wallet balances reduce combined MYR NAV.\nconst validAmount = (value: number) => Number.isFinite(value);

/** Converts an amount to the portfolio reporting currency without changing its native value. */
export function amountInMyr(amount: number, currency: Currency, usdMyrRate: number | null): number | null {
  if (!validAmount(amount)) return null;
  if (currency === "MYR") return amount;
  if (usdMyrRate === null || !Number.isFinite(usdMyrRate) || usdMyrRate <= 0 || usdMyrRate > 100) return null;
  return amount * usdMyrRate;
}

/**
 * Builds a single MYR NAV across USD and MYR holdings plus both cash wallets.
 * Any missing holding valuation or required FX quote withholds the combined
 * denominator and all portfolio weights rather than silently dropping value.
 * Native values are returned unchanged alongside their MYR equivalents.
 */
export function calculateCombinedPortfolio(
  positions: CombinedPortfolioPositionInput[],
  cash: CombinedPortfolioCashInput[],
  usdMyrRate: number | null,
): CombinedPortfolioSummary {
  const fxAvailable = usdMyrRate !== null && Number.isFinite(usdMyrRate) && usdMyrRate > 0 && usdMyrRate <= 100;
  const convertedPositions = positions.map(position => {
    const marketValueMyr = position.marketValue === null
      ? null
      : amountInMyr(position.marketValue, position.currency, usdMyrRate);
    return { ticker: position.ticker, currency: position.currency, marketValue: position.marketValue, marketValueMyr, weightPct: null as number | null };
  });
  const cashMyr = cash.map(item => amountInMyr(item.amount, item.currency, usdMyrRate));
  const valuationComplete = convertedPositions.every(item => item.marketValueMyr !== null) &&
    cashMyr.every(value => value !== null) &&
    (positions.some(item => item.currency === "USD") || cash.some(item => item.currency === "USD") ? fxAvailable : true);
  const investedValueMyr = valuationComplete
    ? convertedPositions.reduce((sum, item) => sum + (item.marketValueMyr ?? 0), 0)
    : null;
  const cashValueMyr = valuationComplete
    ? cashMyr.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  const totalValueMyr = investedValueMyr === null || cashValueMyr === null ? null : investedValueMyr + cashValueMyr;
  if (totalValueMyr !== null && totalValueMyr > 0) {
    for (const position of convertedPositions) {
      position.weightPct = position.marketValueMyr === null ? null : position.marketValueMyr / totalValueMyr * 100;
    }
  }
  return {
    currency: "MYR",
    usdMyrRate: fxAvailable ? usdMyrRate : null,
    fxAvailable,
    valuationComplete,
    investedValueMyr,
    cashValueMyr,
    totalValueMyr,
    cashWeightPct: totalValueMyr !== null && totalValueMyr > 0 && cashValueMyr !== null
      ? cashValueMyr / totalValueMyr * 100
      : null,
    positions: convertedPositions,
  };
}

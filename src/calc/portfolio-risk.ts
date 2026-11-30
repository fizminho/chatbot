import type { Currency } from "./portfolio";

export interface PortfolioRiskPosition {
  ticker: string;
  currency: Currency;
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  averageCost: number;
  stopLoss: number | null;
}

export interface PortfolioRiskTotal {
  currency: Currency;
  totalValue: number | null;
}

export interface CurrencyRiskResult {
  currency: Currency;
  totalValue: number | null;
  eligiblePositions: number;
  coveredPositions: number;
  incompleteTickers: string[];
  netPnlAtStops: number | null;
  worstCaseLoss: number | null;
  worstCaseLossPct: number | null;
}

/**
 * Estimates the combined position P/L if every equity/ETF closes at its
 * current stop. Results stay in native currency. MMFs are cash-equivalents
 * and are intentionally excluded. Missing stops make the result incomplete.
 */
export function calculatePortfolioRisk(
  positions: PortfolioRiskPosition[],
  totals: PortfolioRiskTotal[],
): { currencies: CurrencyRiskResult[] } {
  const currencies: Currency[] = ["USD", "MYR"];
  return {
    currencies: currencies
      .filter(currency => positions.some(p => p.currency === currency) ||
        totals.some(t => t.currency === currency))
      .map(currency => {
        const eligible = positions.filter(p => p.currency === currency && p.assetType !== "mmf" && p.quantity !== 0);
        const incompleteTickers: string[] = [];
        let coveredPositions = 0;
        let netPnlAtStops = 0;
        for (const p of eligible) {
          if (!Number.isFinite(p.quantity) || p.quantity < 0 ||
              !Number.isFinite(p.averageCost) || p.averageCost < 0 ||
              p.stopLoss === null || !Number.isFinite(p.stopLoss) || p.stopLoss <= 0) {
            incompleteTickers.push(p.ticker);
            continue;
          }
          coveredPositions++;
          netPnlAtStops += (p.stopLoss - p.averageCost) * p.quantity;
        }
        const totalValue = totals.find(t => t.currency === currency)?.totalValue ?? null;
        const complete = incompleteTickers.length === 0 && totalValue !== null && Number.isFinite(totalValue) && totalValue > 0;
        const roundedNet = Math.round((netPnlAtStops + Number.EPSILON) * 1e8) / 1e8;
        const worstCaseLoss = incompleteTickers.length === 0
          ? Math.max(0, -roundedNet)
          : null;
        return {
          currency,
          totalValue,
          eligiblePositions: eligible.length,
          coveredPositions,
          incompleteTickers,
          netPnlAtStops: incompleteTickers.length === 0 ? roundedNet : null,
          worstCaseLoss,
          worstCaseLossPct: complete && worstCaseLoss !== null
            ? Math.round((worstCaseLoss / totalValue! * 100 + Number.EPSILON) * 1e8) / 1e8
            : null,
        };
      }),
  };
}

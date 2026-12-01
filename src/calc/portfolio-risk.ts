import type { Currency } from "./portfolio";

export interface PortfolioRiskPosition {
  ticker: string;
  currency: Currency;
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  averageCost: number;
  stopLoss: number | null;
  /** Short-history/IPO-derived stops are provisional, not confirmed risk controls. */
  provisional?: boolean;
}
export interface PortfolioRiskTotal { currency: Currency; totalValue: number | null }
export interface RiskScenario {
  totalValue: number | null;
  eligiblePositions: number;
  coveredPositions: number;
  incompleteTickers: string[];
  netPnlAtStops: number | null;
  worstCaseLoss: number | null;
  worstCaseLossPct: number | null;
}
export interface CurrencyRiskResult extends RiskScenario {
  currency: Currency;
  confirmed: RiskScenario;
  provisional: RiskScenario;
  confirmedTickers: string[];
  provisionalTickers: string[];
}
function scenario(positions: PortfolioRiskPosition[], totalValue: number | null): RiskScenario {
  const eligible = positions.filter(p => p.assetType !== "mmf" && p.quantity !== 0);
  const incompleteTickers: string[] = [];
  let coveredPositions = 0, net = 0;
  for (const p of eligible) {
    if (!Number.isFinite(p.quantity) || p.quantity < 0 || !Number.isFinite(p.averageCost) ||
        p.averageCost < 0 || p.stopLoss === null || !Number.isFinite(p.stopLoss) || p.stopLoss <= 0) {
      incompleteTickers.push(p.ticker); continue;
    }
    coveredPositions++;
    net += (p.stopLoss - p.averageCost) * p.quantity;
  }
  const complete = incompleteTickers.length === 0;
  const roundedNet = Math.round((net + Number.EPSILON) * 1e8) / 1e8;
  const loss = complete ? Math.max(0, -roundedNet) : null;
  return {
    totalValue, eligiblePositions: eligible.length, coveredPositions, incompleteTickers,
    netPnlAtStops: complete ? roundedNet : null,
    worstCaseLoss: loss,
    worstCaseLossPct: loss !== null && totalValue !== null && Number.isFinite(totalValue) && totalValue > 0
      ? Math.round((loss / totalValue * 100 + Number.EPSILON) * 1e8) / 1e8 : null,
  };
}
/**
 * Native-currency stop scenarios. Confirmed excludes short-history positions;
 * provisional isolates them; combined preserves the all-position scenario.
 * These are cost-basis-to-reference-stop scenarios, not guaranteed losses.
 */
export function calculatePortfolioRisk(
  positions: PortfolioRiskPosition[],
  totals: PortfolioRiskTotal[],
): { currencies: CurrencyRiskResult[] } {
  const currencies: Currency[] = ["USD", "MYR"];
  return { currencies: currencies
    .filter(currency => positions.some(p => p.currency === currency) || totals.some(t => t.currency === currency))
    .map(currency => {
      const rows = positions.filter(p => p.currency === currency);
      const totalValue = totals.find(t => t.currency === currency)?.totalValue ?? null;
      const confirmedRows = rows.filter(p => !p.provisional);
      const provisionalRows = rows.filter(p => p.provisional);
      const combined = scenario(rows, totalValue);
      return {
        currency, ...combined,
        confirmed: scenario(confirmedRows, totalValue),
        provisional: scenario(provisionalRows, totalValue),
        confirmedTickers: confirmedRows.filter(p => p.assetType !== "mmf" && p.quantity > 0).map(p => p.ticker),
        provisionalTickers: provisionalRows.filter(p => p.assetType !== "mmf" && p.quantity > 0).map(p => p.ticker),
      };
    }),
  };
}

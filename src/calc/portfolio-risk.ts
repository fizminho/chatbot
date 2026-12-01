import type { Currency } from "./portfolio";

export interface PortfolioRiskPosition {
  ticker: string;
  currency: Currency;
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  averageCost: number;
  stopLoss: number | null;
  currentPrice?: number | null;
  /** Short-history/IPO-derived stops are provisional, not confirmed risk controls. */
  provisional?: boolean;
}
export interface PortfolioRiskTotal { currency: Currency; totalValue: number | null }
export interface PositionStopRisk {
  ticker: string;
  provisional: boolean;
  pnlAtStop: number | null;
  grossLoss: number | null;
  gainAtStop: number | null;
  /** Current market value minus stop value; distinct from cost-basis P/L at stop. */
  priceToStopExposure: number | null;
  grossLossContributionPct: number | null;
}
export interface RiskScenario {
  totalValue: number | null;
  eligiblePositions: number;
  coveredPositions: number;
  incompleteTickers: string[];
  netPnlAtStops: number | null;
  worstCaseLoss: number | null;
  worstCaseLossPct: number | null;
  grossLoss: number | null;
  gainOffset: number | null;
  positions: PositionStopRisk[];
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
  let coveredPositions = 0, net = 0, grossLoss = 0, gainOffset = 0;
  const positionRisks: PositionStopRisk[] = [];
  for (const p of eligible) {
    if (!Number.isFinite(p.quantity) || p.quantity < 0 || !Number.isFinite(p.averageCost) ||
        p.averageCost < 0 || p.stopLoss === null || !Number.isFinite(p.stopLoss) || p.stopLoss <= 0) {
      incompleteTickers.push(p.ticker);
      positionRisks.push({ticker:p.ticker,provisional:p.provisional===true,pnlAtStop:null,grossLoss:null,gainAtStop:null,priceToStopExposure:null,grossLossContributionPct:null});
      continue;
    }
    coveredPositions++;
    const pnl=(p.stopLoss-p.averageCost)*p.quantity;
    const loss=Math.max(0,-pnl), gain=Math.max(0,pnl);
    net+=pnl;grossLoss+=loss;gainOffset+=gain;
    const exposure = p.currentPrice !== null && p.currentPrice !== undefined && Number.isFinite(p.currentPrice) && p.currentPrice > p.stopLoss
      ? (p.currentPrice - p.stopLoss) * p.quantity : null;
    positionRisks.push({ticker:p.ticker,provisional:p.provisional===true,pnlAtStop:pnl,grossLoss:loss,gainAtStop:gain,priceToStopExposure:exposure,grossLossContributionPct:null});
  }
  const complete = incompleteTickers.length === 0;
  const roundedNet = Math.round((net + Number.EPSILON) * 1e8) / 1e8;
  const loss = complete ? Math.max(0, -roundedNet) : null;
  if(complete&&grossLoss>0)for(const position of positionRisks)if(position.grossLoss!==null)position.grossLossContributionPct=Math.round((position.grossLoss/grossLoss*100+Number.EPSILON)*1e8)/1e8;
  return {
    totalValue, eligiblePositions: eligible.length, coveredPositions, incompleteTickers,
    netPnlAtStops: complete ? roundedNet : null,
    worstCaseLoss: loss,
    worstCaseLossPct: loss !== null && totalValue !== null && Number.isFinite(totalValue) && totalValue > 0
      ? Math.round((loss / totalValue * 100 + Number.EPSILON) * 1e8) / 1e8 : null,
    grossLoss:complete?Math.round((grossLoss+Number.EPSILON)*1e8)/1e8:null,
    gainOffset:complete?Math.round((gainOffset+Number.EPSILON)*1e8)/1e8:null,
    positions:positionRisks,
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

export type Currency = "USD" | "MYR";

export interface PositionInput {
  ticker: string;
  currency: Currency;
  qty: number;
  avgCost: number;
  marketPrice: number | null;
}

export interface CashInput { currency: Currency; amount: number }

export interface TradeInput {
  id: number;
  ticker: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  fee: number;
  ts?: string | null;
  currency?: Currency | null;
  usdMyrRate?: number | null;
}

export interface PositionResult {
  ticker: string;
  currency: Currency;
  quantity: number;
  averageCost: number;
  marketPrice: number | null;
  costBasis: number;
  marketValue: number | null;
  unrealizedPnl: number | null;
  unrealizedReturnPct: number | null;
  realizedPnl: number | null;
  realizedHistoryComplete: boolean;
  weightPct: number | null;
}

export interface CurrencySummary {
  currency: Currency;
  cash: number;
  investedValue: number;
  totalValue: number | null;
  cashWeightPct: number | null;
  costBasis: number;
  unrealizedPnl: number | null;
  realizedPnlKnown: number;
  positionsWithPrices: number;
  positionsWithoutPrices: number;
}

export interface PortfolioCalculation {
  positions: PositionResult[];
  currencies: CurrencySummary[];
}

const EPSILON = 1e-8;
const validNonNegative = (n: number) => Number.isFinite(n) && n >= 0;
const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 1e8) / 1e8;

function replayTrades(ticker: string, trades: TradeInput[]) {
  let qty = 0;
  let averageCost = 0;
  let realizedPnl = 0;
  let valid = true;
  let matchedSellQuantity = 0;
  const ordered = trades.filter(t => t.ticker.trim().toUpperCase() === ticker.trim().toUpperCase()).slice().sort((a, b) => a.id - b.id);
  for (const t of ordered) {
    if (![t.qty, t.price, t.fee].every(validNonNegative) || t.qty <= 0) {
      valid = false;
      break;
    }
    if (t.side === "buy") {
      const nextQty = qty + t.qty;
      averageCost = nextQty > 0 ? ((qty * averageCost) + (t.qty * t.price) + t.fee) / nextQty : 0;
      qty = nextQty;
    } else {
      const matchedQty = Math.min(t.qty, qty);
      if (matchedQty > EPSILON) {
        realizedPnl += (matchedQty * (t.price - averageCost)) - (t.fee * matchedQty / t.qty);
        matchedSellQuantity += matchedQty;
      }
      if (t.qty > qty + EPSILON) valid = false;
      qty = Math.max(0, qty - t.qty);
      if (qty <= EPSILON) {
        qty = 0;
        averageCost = 0;
      }
    }
  }
  return { qty, averageCost, realizedPnl: roundMoney(realizedPnl), valid, hasTrades: ordered.length > 0, matchedSellQuantity };
}

/**
 * Calculates values in each instrument's native currency. It deliberately does
 * not add USD to MYR. FX conversion belongs in the market-data/report phase.
 */
export function calculatePortfolio(
  positions: PositionInput[],
  cash: CashInput[],
  trades: TradeInput[] = [],
): PortfolioCalculation {
  const seen = new Set<string>();
  for (const p of positions) {
    if (!p.ticker || seen.has(p.ticker)) throw new Error(`Duplicate or empty ticker: ${p.ticker}`);
    seen.add(p.ticker);
    if (!validNonNegative(p.qty) || !validNonNegative(p.avgCost) ||
        (p.marketPrice !== null && !validNonNegative(p.marketPrice))) {
      throw new Error(`Invalid numeric value for ${p.ticker}`);
    }
  }
  // Cash is a signed ledger balance: buys may legitimately exceed recorded deposits until the missing funding is entered.
  for (const c of cash) if (!Number.isFinite(c.amount)) throw new Error("Cash must be a finite amount.");

  const results: PositionResult[] = positions.map(p => {
    const costBasis = p.qty * p.avgCost;
    const marketValue = p.marketPrice === null ? null : p.qty * p.marketPrice;
    const replay = replayTrades(p.ticker, trades);
    const historyMatches = replay.valid && replay.hasTrades &&
      Math.abs(replay.qty - p.qty) <= 1e-6 &&
      Math.abs(replay.averageCost - p.avgCost) <= Math.max(1e-6, Math.abs(p.avgCost) * 1e-6);
    return {
      ticker: p.ticker,
      currency: p.currency,
      quantity: p.qty,
      averageCost: p.avgCost,
      marketPrice: p.marketPrice,
      costBasis: roundMoney(costBasis),
      marketValue: marketValue === null ? null : roundMoney(marketValue),
      unrealizedPnl: marketValue === null ? null : roundMoney(marketValue - costBasis),
      unrealizedReturnPct: marketValue === null || costBasis === 0 ? null : roundMoney(((marketValue - costBasis) / costBasis) * 100),
      realizedPnl: replay.matchedSellQuantity > EPSILON ? replay.realizedPnl : historyMatches ? 0 : null,
      realizedHistoryComplete: historyMatches,
      weightPct: null,
    };
  });

  const currencies: Currency[] = ["USD", "MYR"];
  const summaries: CurrencySummary[] = currencies.map(currency => {
    const matching = results.filter(p => p.currency === currency);
    const currencyCash = cash.filter(c => c.currency === currency).reduce((sum, c) => sum + c.amount, 0);
    const priced = matching.filter(p => p.marketValue !== null);
    const unpriced = matching.filter(p => p.marketValue === null);
    const investedValue = priced.reduce((sum, p) => sum + (p.marketValue ?? 0), 0);
    const totalValue = unpriced.length === 0 ? investedValue + currencyCash : null;
    const costBasis = matching.reduce((sum, p) => sum + p.costBasis, 0);
    const unrealizedPnl = unpriced.length === 0
      ? priced.reduce((sum, p) => sum + (p.unrealizedPnl ?? 0), 0)
      : null;
    if (totalValue !== null && totalValue > 0) {
      for (const p of results) {
        if (p.currency === currency && p.marketValue !== null) {
          p.weightPct = roundMoney((p.marketValue / totalValue) * 100);
        }
      }
    }
    return {
      currency,
      cash: roundMoney(currencyCash),
      investedValue: roundMoney(investedValue),
      totalValue: totalValue === null ? null : roundMoney(totalValue),
      cashWeightPct: totalValue === null || totalValue <= 0 ? null : roundMoney((currencyCash / totalValue) * 100),
      costBasis: roundMoney(costBasis),
      unrealizedPnl: unrealizedPnl === null ? null : roundMoney(unrealizedPnl),
      realizedPnlKnown: roundMoney(matching.reduce((sum, p) => sum + (p.realizedPnl ?? 0), 0)),
      positionsWithPrices: priced.length,
      positionsWithoutPrices: unpriced.length,
    };
  }).filter(s => s.cash !== 0 || positions.some(p => p.currency === s.currency));

  return { positions: results, currencies: summaries };
}

export interface BacktestTrade {
  netR: number;
  netPnl: number;
  entryDate: string;
  exitDate: string;
  exitReason: string;
}
export interface TradeSummary {
  count: number; wins: number; losses: number;
  winRatePct: number | null; expectancyR: number | null;
  averageWinR: number | null; averageLossR: number | null;
  profitFactor: number | null; bootstrapLower90R: number | null;
}
function quantile(sorted: number[], probability: number): number | null {
  if (!sorted.length) return null;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.floor(probability * (sorted.length - 1))));
  return sorted[index];
}
/** Deterministic IID bootstrap. Trade dependence is a documented limitation. */
export function bootstrapMeanLowerBound(values: number[], confidence = 0.9, iterations = 2000, seed = 20261205): number | null {
  if (!values.length || values.some(value => !Number.isFinite(value))) return null;
  if (!(confidence > 0 && confidence < 1) || !Number.isInteger(iterations) || iterations < 100) {
    throw new Error("Bootstrap confidence must be between zero and one and iterations must be at least 100.");
  }
  let state = seed >>> 0;
  const means: number[] = [];
  for (let sample = 0; sample < iterations; sample++) {
    let total = 0;
    for (let i = 0; i < values.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      total += values[state % values.length];
    }
    means.push(total / values.length);
  }
  means.sort((a, b) => a - b);
  return quantile(means, (1 - confidence) / 2);
}
export function summarizeTrades(trades: BacktestTrade[]): TradeSummary {
  const returns = trades.map(trade => trade.netR).filter(Number.isFinite);
  const wins = returns.filter(value => value > 0), losses = returns.filter(value => value < 0);
  const grossWins = wins.reduce((sum, value) => sum + value, 0);
  const grossLosses = -losses.reduce((sum, value) => sum + value, 0);
  return {
    count: returns.length, wins: wins.length, losses: losses.length,
    winRatePct: returns.length ? wins.length / returns.length * 100 : null,
    expectancyR: returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : null,
    averageWinR: wins.length ? grossWins / wins.length : null,
    averageLossR: losses.length ? -grossLosses / losses.length : null,
    profitFactor: grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? null : 0,
    bootstrapLower90R: bootstrapMeanLowerBound(returns),
  };
}
export function maximumDrawdownPct(equity: number[]): number | null {
  if (!equity.length || equity.some(value => !Number.isFinite(value) || value <= 0)) return null;
  let peak = equity[0], worst = 0;
  for (const value of equity) { peak = Math.max(peak, value); worst = Math.min(worst, (value / peak - 1) * 100); }
  return worst;
}
export function decisionFlipsPer20Bars(actions: string[]): number | null {
  if (actions.length < 2) return null;
  let flips = 0;
  for (let i = 1; i < actions.length; i++) if (actions[i] !== actions[i - 1]) flips++;
  return flips / (actions.length - 1) * 20;
}

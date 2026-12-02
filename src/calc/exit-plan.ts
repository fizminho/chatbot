undefined
export interface TargetAnchor {
  asOfDate: string;
  takeProfit1: number;
  takeProfit2: number;
}

/**
 * Preserve the first valid target ladder recorded for the current purchase
 * cycle. Current price may change reward/risk, but cannot drag the targets
 * toward price. A new purchase cycle supplies a new anchor upstream.
 */
export function calculateAnchoredTargets(
  anchor: TargetAnchor,
  currentPrice: number | null,
  stopLoss: number | null,
  currentNote: string,
): { takeProfit1: number; takeProfit2: number; riskReward1: number | null; riskReward2: number | null; note: string } | null {
  if (!anchor.asOfDate || !Number.isFinite(anchor.takeProfit1) || !Number.isFinite(anchor.takeProfit2) ||
      anchor.takeProfit1 <= 0 || anchor.takeProfit2 <= anchor.takeProfit1) return null;
  const risk = currentPrice !== null && stopLoss !== null && Number.isFinite(currentPrice) &&
    Number.isFinite(stopLoss) && currentPrice > stopLoss ? currentPrice - stopLoss : null;
  return {
    takeProfit1: anchor.takeProfit1,
    takeProfit2: anchor.takeProfit2,
    riskReward1: risk !== null && anchor.takeProfit1 > currentPrice! ? (anchor.takeProfit1 - currentPrice!) / risk : null,
    riskReward2: risk !== null && anchor.takeProfit2 > currentPrice! ? (anchor.takeProfit2 - currentPrice!) / risk : null,
    note: currentNote + " Target ladder anchored to the first valid plan since the latest recorded purchase (" + anchor.asOfDate + "); price-only declines do not lower TP1 or TP2.",
  };
}

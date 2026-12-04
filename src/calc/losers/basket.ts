import { calculateCombinedBuyingPower, isFxRateFresh } from "../fx";

export interface LosersBasketCandidate {
  ticker: string;
  verdict: string;
  researchScore: number;
  currency: "USD" | "MYR";
  price: number;
  stopLoss: number;
  lotSize: number;
  cluster: string;
  confidenceFactor: number;
  existingValueMyr: number;
}
export interface LosersBasketInput {
  candidates: LosersBasketCandidate[];
  totalBudget: number;
  budgetCurrency: "USD" | "MYR";
  cashByCurrency: { USD: number; MYR: number };
  combinedNavMyr: number;
  usdMyrRate: number | null;
  fxAsOf: string | null;
  currentStopExposureMyr: number;
  maxNames?: number;
  perNameCapPct?: number;
  maxWeightPct?: number;
  riskPerIdeaPct?: number;
  aggregateStopExposureCapPct?: number;
  now?: Date;
}
export interface LosersBasketAllocation {
  ticker: string;
  currency: "USD" | "MYR";
  quantity: number;
  lotSize: number;
  cashRequired: number;
  cashRequiredMyr: number;
  stopRiskMyr: number;
  projectedWeightPct: number;
  cluster: string;
}
export interface LosersBasketResult {
  status: "ready" | "insufficient_data";
  allocations: LosersBasketAllocation[];
  excluded: Array<{ ticker: string; reasons: string[] }>;
  cashAfter: { USD: number; MYR: number };
  combinedCashAfterMyr: number | null;
  budgetRemainingMyr: number | null;
  aggregateStopExposureMyr: number | null;
  namesSelected: number;
  reasons: string[];
}

const empty = (reason: string): LosersBasketResult => ({
  status: "insufficient_data", allocations: [], excluded: [], cashAfter: { USD: 0, MYR: 0 },
  combinedCashAfterMyr: null, budgetRemainingMyr: null, aggregateStopExposureMyr: null,
  namesSelected: 0, reasons: [reason],
});
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const floorLot = (quantity: number, lotSize: number): number =>
  Math.floor((quantity + 1e-10) / lotSize) * lotSize;

/**
 * Greedy read-only basket planner. Native wallets are tracked separately; combined
 * cash/risk/weight are calculated in MYR only with a fresh validated FX quote.
 */
export function planLosersBasket(input: LosersBasketInput): LosersBasketResult {
  const now = input.now ?? new Date();
  const fxRate = input.usdMyrRate;
  if (!finite(input.totalBudget) || input.totalBudget <= 0 ||
      !finite(input.combinedNavMyr) || input.combinedNavMyr <= 0 ||
      !finite(input.currentStopExposureMyr) || input.currentStopExposureMyr < 0 ||
      !finite(input.cashByCurrency.USD) || input.cashByCurrency.USD < 0 ||
      !finite(input.cashByCurrency.MYR) || input.cashByCurrency.MYR < 0 ||
      fxRate === null || !finite(fxRate) || fxRate <= 0 || fxRate > 100 ||
      !input.fxAsOf || !isFxRateFresh(input.fxAsOf, now)) {
    return empty("A positive budget, complete cash/NAV values and a fresh validated MYR=X rate are required.");
  }
  const initialBuyingPower = calculateCombinedBuyingPower(input.cashByCurrency, fxRate, input.budgetCurrency);
  if (!initialBuyingPower) return empty("Combined buying power is unavailable; no native-sleeve fallback is used.");
  const maxNames = input.maxNames ?? 3;
  const perNameCapPct = input.perNameCapPct ?? 25;
  const maxWeightPct = input.maxWeightPct ?? 25;
  const riskPerIdeaPct = input.riskPerIdeaPct ?? 0.5;
  const aggregateCapPct = input.aggregateStopExposureCapPct ?? 5;
  if (!Number.isInteger(maxNames) || maxNames < 1 || maxNames > 10 ||
      [perNameCapPct, maxWeightPct, riskPerIdeaPct, aggregateCapPct].some(value => !finite(value) || value <= 0 || value > 100)) {
    return empty("Basket limits are invalid.");
  }

  const cashAfter = { ...input.cashByCurrency };
  const initialBudgetMyr = input.totalBudget * (input.budgetCurrency === "USD" ? fxRate : 1);
  let budgetRemainingMyr = Math.min(initialBudgetMyr, initialBuyingPower.combinedMyr);
  let combinedCashAfterMyr = initialBuyingPower.combinedMyr;
  let aggregateStopExposureMyr = input.currentStopExposureMyr;
  const aggregateStopCapMyr = input.combinedNavMyr * aggregateCapPct / 100;
  const allocations: LosersBasketAllocation[] = [];
  const excluded: Array<{ ticker: string; reasons: string[] }> = [];
  const clusters = new Set<string>();
  const sorted = [...input.candidates].sort((a, b) => b.researchScore - a.researchScore || a.ticker.localeCompare(b.ticker));

  for (const candidate of sorted) {
    const reasons: string[] = [];
    if (allocations.length >= maxNames) reasons.push("Maximum basket name count reached.");
    if (candidate.verdict !== "candidate_stabilising") reasons.push("Only candidate_stabilising names can enter the basket.");
    if (!candidate.ticker || !finite(candidate.researchScore) || !finite(candidate.price) || candidate.price <= 0 ||
        !finite(candidate.stopLoss) || candidate.stopLoss <= 0 || candidate.stopLoss >= candidate.price ||
        !Number.isInteger(candidate.lotSize) || candidate.lotSize <= 0 ||
        !candidate.cluster || !finite(candidate.confidenceFactor) || candidate.confidenceFactor <= 0 || candidate.confidenceFactor > 1 ||
        !finite(candidate.existingValueMyr) || candidate.existingValueMyr < 0) {
      reasons.push("Candidate sizing or identity evidence is invalid.");
    }
    if (clusters.has(candidate.cluster)) reasons.push("Another selected name already occupies this sector/correlation cluster.");
    if (reasons.length) { excluded.push({ ticker: candidate.ticker, reasons }); continue; }

    const currencyRate = candidate.currency === "USD" ? fxRate : 1;
    const priceMyr = candidate.price * currencyRate;
    const perShareRiskMyr = (candidate.price - candidate.stopLoss) * currencyRate;
    const riskBudgetMyr = input.combinedNavMyr * (riskPerIdeaPct / 100) * candidate.confidenceFactor;
    const nameBudgetCapMyr = initialBudgetMyr * perNameCapPct / 100;
    const weightRoomMyr = input.combinedNavMyr * maxWeightPct / 100 - candidate.existingValueMyr;
    const aggregateRiskRoomMyr = aggregateStopCapMyr - aggregateStopExposureMyr;
    const combinedCashQty = combinedCashAfterMyr / priceMyr;
    const nativeCashQty = cashAfter[candidate.currency] / candidate.price;
    const budgetQty = Math.min(budgetRemainingMyr, nameBudgetCapMyr, weightRoomMyr) / priceMyr;
    const riskQty = Math.min(riskBudgetMyr, aggregateRiskRoomMyr) / perShareRiskMyr;
    const rawQuantity = Math.min(combinedCashQty, nativeCashQty, budgetQty, riskQty);
    const quantity = floorLot(rawQuantity, candidate.lotSize);
    if (weightRoomMyr <= 0) reasons.push("Projected combined portfolio weight would exceed the per-name cap.");
    if (aggregateRiskRoomMyr <= 0) reasons.push("Aggregate stop-exposure cap is already reached.");
    if (cashAfter[candidate.currency] < candidate.price * candidate.lotSize) reasons.push("Insufficient native-currency wallet cash for one lot.");
    if (budgetRemainingMyr < priceMyr * candidate.lotSize) reasons.push("Remaining basket budget cannot fund one lot.");
    if (riskBudgetMyr < perShareRiskMyr * candidate.lotSize) reasons.push("Per-idea stop-risk budget cannot fund one lot.");
    if (quantity <= 0 && !reasons.length) reasons.push("No whole lot fits all cash, budget, weight and stop-risk constraints.");
    if (reasons.length) { excluded.push({ ticker: candidate.ticker, reasons }); continue; }

    const cashRequired = quantity * candidate.price;
    const cashRequiredMyr = cashRequired * currencyRate;
    const stopRiskMyr = quantity * perShareRiskMyr;
    cashAfter[candidate.currency] -= cashRequired;
    combinedCashAfterMyr -= cashRequiredMyr;
    budgetRemainingMyr -= cashRequiredMyr;
    aggregateStopExposureMyr += stopRiskMyr;
    clusters.add(candidate.cluster);
    allocations.push({
      ticker: candidate.ticker, currency: candidate.currency, quantity, lotSize: candidate.lotSize,
      cashRequired, cashRequiredMyr, stopRiskMyr,
      projectedWeightPct: (candidate.existingValueMyr + cashRequiredMyr) / input.combinedNavMyr * 100,
      cluster: candidate.cluster,
    });
  }
  return {
    status: "ready", allocations, excluded, cashAfter, combinedCashAfterMyr,
    budgetRemainingMyr, aggregateStopExposureMyr, namesSelected: allocations.length,
    reasons: allocations.length
      ? ["Allocations are illustrative research sizing only. Native wallets remain separate; combined MYR limits use the fresh FX quote."]
      : ["No candidate passed all basket cash, budget, concentration, cluster and stop-risk constraints."],
  };
}

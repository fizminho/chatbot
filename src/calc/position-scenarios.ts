export interface PositionScenarioInput {
  currentQuantity: number;
  averageCost: number;
  currentPrice: number;
  stopLoss: number | null;
  proposedAddQuantity: number | null;
  purchaseFee: number;
  cashAvailable: number;
  cashAfterProposedAdd: number | null;
  currencyPortfolioValue: number | null;
}
export interface PositionScenario {
  action: "HOLD" | "BUY_MORE" | "REDUCE_25" | "WAIT";
  quantity: number;
  averageCost: number;
  positionValue: number;
  positionWeightPct: number | null;
  cashAfter: number;
  stopRiskFromCurrentPrice: number | null;
  grossTrimProceeds: number;
  note: string;
}
export interface PositionScenarioComparison {
  scenarios: PositionScenario[];
  proposedAddQuantity: number | null;
  addScenarioAvailable: boolean;
}
/** Read-only comparison. REDUCE_25 is a mathematical scenario, not a broker-lot order. */
export function comparePositionScenarios(input: PositionScenarioInput): PositionScenarioComparison {
  const finite = (n: number) => Number.isFinite(n);
  const valid = finite(input.currentQuantity) && input.currentQuantity >= 0 &&
    finite(input.averageCost) && input.averageCost >= 0 &&
    finite(input.currentPrice) && input.currentPrice > 0 &&
    finite(input.cashAvailable) && input.cashAvailable >= 0;
  if (!valid) return { scenarios: [], proposedAddQuantity: input.proposedAddQuantity, addScenarioAvailable: false };
  const value = (quantity: number) => quantity * input.currentPrice;
  const weight = (quantity: number) => input.currencyPortfolioValue !== null &&
    finite(input.currencyPortfolioValue) && input.currencyPortfolioValue > 0
      ? value(quantity) / input.currencyPortfolioValue * 100 : null;
  const stopRisk = (quantity: number) => input.stopLoss !== null && finite(input.stopLoss) &&
    input.stopLoss > 0 && input.stopLoss < input.currentPrice
      ? (input.currentPrice - input.stopLoss) * quantity : null;
  const hold: PositionScenario = {
    action: "HOLD", quantity: input.currentQuantity, averageCost: input.averageCost,
    positionValue: value(input.currentQuantity), positionWeightPct: weight(input.currentQuantity),
    cashAfter: input.cashAvailable, stopRiskFromCurrentPrice: stopRisk(input.currentQuantity),
    grossTrimProceeds: 0, note: "Keep the existing position and current stop unchanged.",
  };
  const trimQuantity = input.currentQuantity * 0.25;
  const reducedQuantity = input.currentQuantity - trimQuantity;
  const reduce: PositionScenario = {
    action: "REDUCE_25", quantity: reducedQuantity, averageCost: input.averageCost,
    positionValue: value(reducedQuantity), positionWeightPct: weight(reducedQuantity),
    cashAfter: input.cashAvailable + value(trimQuantity),
    stopRiskFromCurrentPrice: stopRisk(reducedQuantity), grossTrimProceeds: value(trimQuantity),
    note: "Illustrative 25% trim at the current close, before fees and lot-size checks; not an order instruction.",
  };
  const addQuantity = input.proposedAddQuantity;
  const addValid = addQuantity !== null && finite(addQuantity) && addQuantity > 0 &&
    input.cashAfterProposedAdd !== null && finite(input.cashAfterProposedAdd) && input.cashAfterProposedAdd >= -1e-8;
  let add: PositionScenario | null = null;
  if (addValid && addQuantity !== null && input.cashAfterProposedAdd !== null) {
    const nextQuantity = input.currentQuantity + addQuantity;
    const nextAverage = nextQuantity > 0
      ? (input.currentQuantity * input.averageCost + addQuantity * input.currentPrice + Math.max(0, input.purchaseFee)) / nextQuantity
      : input.averageCost;
    add = {
      action: "BUY_MORE", quantity: nextQuantity, averageCost: nextAverage,
      positionValue: value(nextQuantity), positionWeightPct: weight(nextQuantity),
      cashAfter: Math.max(0, input.cashAfterProposedAdd), stopRiskFromCurrentPrice: stopRisk(nextQuantity),
      grossTrimProceeds: 0, note: "Hypothetical purchase at the latest daily close; existing stop is not widened.",
    };
  }
  const wait: PositionScenario = {
    ...hold, action: "WAIT", note: "Make no trade now; retain current quantity and cash while waiting for better evidence or entry conditions.",
  };
  return { scenarios: [hold, ...(add ? [add] : []), reduce, wait], proposedAddQuantity: addQuantity, addScenarioAvailable: !!add };
}

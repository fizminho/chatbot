import { estimateMoomooMySellFees, type FeeEstimate } from "./fees";

export interface PositionScenarioInput {
  currency?: "USD" | "MYR";
  currentQuantity: number;
  averageCost: number;
  currentPrice: number;
  stopLoss: number | null;
  proposedAddQuantity: number | null;
  purchaseFee: number;
  cashAvailable: number;
  cashAfterProposedAdd: number | null;
  currencyPortfolioValue: number | null;
  combinedPortfolioValueMyr?: number | null;
  /** When supplied, REDUCE_25 must use this known tradable increment. Null means unknown. */
  quantityIncrement?: number | null;
  /** Cost-basis-to-stop risk from the deterministic portfolio report. */
  currentGrossLossAtStop?: number | null;
  currentGainAtStop?: number | null;
  currentNetPnlAtStop?: number | null;
  assetType?: "equity" | "etf";
  usdMyr?: number | null;
}
export interface PositionScenario {
  action: "HOLD" | "BUY_MORE" | "REDUCE_25" | "WAIT";
  quantity: number;
  averageCost: number;
  positionValue: number;
  positionWeightPct: number | null;
  nativeCurrencyPositionWeightPct?: number | null;
  cashAfter: number;
  /** Price-to-stop distance, not cost-basis loss. */
  priceToStopExposure: number | null;
  grossLossAtStop: number | null;
  gainAtStop: number | null;
  netPnlAtStop: number | null;
  grossTrimProceeds: number;
  estimatedSellFees: FeeEstimate | null;
  netTrimProceeds: number | null;
  cashAfterNetOfFees: number | null;
  note: string;
}
export interface PositionScenarioComparison {
  scenarios: PositionScenario[];
  proposedAddQuantity: number | null;
  addScenarioAvailable: boolean;
}
/** Read-only comparison. Broker increments are enforced when supplied. */
export function comparePositionScenarios(input: PositionScenarioInput): PositionScenarioComparison {
  const finite = (n: number) => Number.isFinite(n);
  const valid = finite(input.currentQuantity) && input.currentQuantity >= 0 &&
    finite(input.averageCost) && input.averageCost >= 0 &&
    finite(input.currentPrice) && input.currentPrice > 0 &&
    finite(input.cashAvailable) && input.cashAvailable >= 0;
  if (!valid) return { scenarios: [], proposedAddQuantity: input.proposedAddQuantity, addScenarioAvailable: false };
  const value = (quantity: number) => quantity * input.currentPrice;
  const nativeWeight = (quantity: number) => input.currencyPortfolioValue !== null &&
    finite(input.currencyPortfolioValue) && input.currencyPortfolioValue > 0
      ? value(quantity) / input.currencyPortfolioValue * 100 : null;
  const weight = (quantity: number) => {
    if (input.combinedPortfolioValueMyr !== undefined) {
      const rate = input.currency === "USD" ? input.usdMyr : 1;
      if (input.combinedPortfolioValueMyr === null || !finite(input.combinedPortfolioValueMyr) ||
          input.combinedPortfolioValueMyr <= 0 || rate === null || rate === undefined ||
          !finite(rate) || rate <= 0) return null;
      return value(quantity) * rate / input.combinedPortfolioValueMyr * 100;
    }
    return nativeWeight(quantity);
  };
  const priceToStopExposure = (quantity: number) => input.stopLoss !== null && finite(input.stopLoss) &&
    input.stopLoss > 0 && input.stopLoss < input.currentPrice
      ? (input.currentPrice - input.stopLoss) * quantity : null;
  const scale = (quantity: number) => input.currentQuantity > 0 ? quantity / input.currentQuantity : 0;
  const stopMetrics = (quantity: number) => {
    if (input.currentQuantity <= 0 || input.currentGrossLossAtStop == null ||
        input.currentGainAtStop == null || input.currentNetPnlAtStop == null ||
        ![input.currentGrossLossAtStop, input.currentGainAtStop, input.currentNetPnlAtStop].every(finite)) {
      return { grossLossAtStop: null, gainAtStop: null, netPnlAtStop: null };
    }
    const ratio = scale(quantity);
    return {
      grossLossAtStop: input.currentGrossLossAtStop * ratio,
      gainAtStop: input.currentGainAtStop * ratio,
      netPnlAtStop: input.currentNetPnlAtStop * ratio,
    };
  };
  const metrics = stopMetrics(input.currentQuantity);
  const hold: PositionScenario = {
    action: "HOLD", quantity: input.currentQuantity, averageCost: input.averageCost,
    positionValue: value(input.currentQuantity), positionWeightPct: weight(input.currentQuantity), nativeCurrencyPositionWeightPct: nativeWeight(input.currentQuantity),
    cashAfter: input.cashAvailable, priceToStopExposure: priceToStopExposure(input.currentQuantity),
    ...metrics, grossTrimProceeds: 0, estimatedSellFees: null, netTrimProceeds: null, cashAfterNetOfFees: null,
    note: "Keep the existing position, cash and current stop unchanged.",
  };
  const increment = input.quantityIncrement;
  const trimQuantity = increment === undefined
    ? input.currentQuantity * 0.25
    : increment !== null && finite(increment) && increment > 0
      ? Math.floor((input.currentQuantity * 0.25 + 1e-10) / increment) * increment
      : 0;
  const reduce: PositionScenario | null = trimQuantity > 0 && trimQuantity < input.currentQuantity
    ? (() => {
      const reducedQuantity = input.currentQuantity - trimQuantity;
      const stop = stopMetrics(reducedQuantity);
      const estimatedSellFees = estimateMoomooMySellFees({
        market: input.currency === "USD" ? "US" : "MY",
        instrument: input.assetType === "etf" ? "etf" : "equity",
        quantity: trimQuantity, price: input.currentPrice, usdMyr: input.usdMyr,
      });
      const netTrimProceeds = estimatedSellFees.netProceeds;
      return {
        action: "REDUCE_25", quantity: reducedQuantity, averageCost: input.averageCost,
        positionValue: value(reducedQuantity), positionWeightPct: weight(reducedQuantity), nativeCurrencyPositionWeightPct: nativeWeight(reducedQuantity),
        cashAfter: input.cashAvailable + value(trimQuantity),
        priceToStopExposure: priceToStopExposure(reducedQuantity),
        ...stop, grossTrimProceeds: value(trimQuantity), estimatedSellFees,
        netTrimProceeds, cashAfterNetOfFees: netTrimProceeds === null ? null : input.cashAvailable + netTrimProceeds,
        note: increment === undefined
          ? "Mathematical 25% trim only; broker lot-size validity is not confirmed."
          : "Trim quantity is rounded down to the known tradable increment; actual percentage may be below 25%. Illustrative only, before fees and broker checks.",
      };
    })()
    : null;
  const addQuantity = input.proposedAddQuantity;
  const addValid = addQuantity !== null && finite(addQuantity) && addQuantity > 0 &&
    input.cashAfterProposedAdd !== null && finite(input.cashAfterProposedAdd) && input.cashAfterProposedAdd >= -1e-8;
  let add: PositionScenario | null = null;
  if (addValid && addQuantity !== null && input.cashAfterProposedAdd !== null) {
    const nextQuantity = input.currentQuantity + addQuantity;
    const nextAverage = nextQuantity > 0
      ? (input.currentQuantity * input.averageCost + addQuantity * input.currentPrice + Math.max(0, input.purchaseFee)) / nextQuantity
      : input.averageCost;
    const net = input.stopLoss !== null && input.stopLoss > 0 ? (input.stopLoss - nextAverage) * nextQuantity : null;
    add = {
      action: "BUY_MORE", quantity: nextQuantity, averageCost: nextAverage,
      positionValue: value(nextQuantity), positionWeightPct: weight(nextQuantity), nativeCurrencyPositionWeightPct: nativeWeight(nextQuantity),
      cashAfter: Math.max(0, input.cashAfterProposedAdd),
      priceToStopExposure: priceToStopExposure(nextQuantity),
      grossLossAtStop: net === null ? null : Math.max(0, -net),
      gainAtStop: net === null ? null : Math.max(0, net),
      netPnlAtStop: net,
      grossTrimProceeds: 0, estimatedSellFees: null, netTrimProceeds: null, cashAfterNetOfFees: null, note: "Hypothetical purchase at the latest daily close; existing stop is not widened.",
    };
  }
  const wait: PositionScenario = {
    ...hold, action: "WAIT",
    note: "No transaction now. Exposure, quantity and cash remain identical to HOLD until a defined evidence or entry condition changes.",
  };
  return { scenarios: [hold, ...(add ? [add] : []), ...(reduce ? [reduce] : []), wait], proposedAddQuantity: addQuantity, addScenarioAvailable: !!add };
}

import type { ComputedReport } from "./report";

export interface ReportPositionScenarioContext {
  ticker: string;
  currency: "USD" | "MYR";
  current: { quantity: number; averageCost: number; marketPrice: number | null; stopLoss: number | null };
  addMoreAssessment: "not_assessed_without_purchase_size";
  weightBasis: "combined_myr_including_cash" | "native_currency_sleeve_including_cash";
  quantityIncrement: number | null;
  scenarios: PositionScenario[];
  limitation?: string;
  feeProfile?: string;
}

/** Builds read-only scenarios from report values and reconciled cost-basis stop risk. */
export function buildReportPositionScenarioContext(report: ComputedReport, usdMyr?: number | null): ReportPositionScenarioContext[] {
  const combinedBasisRequested = report.combinedPortfolio !== undefined;
  const scenarioFx = report.combinedPortfolio?.usdMyrRate ?? usdMyr;
  return report.positions
    .filter(position => position.portfolio.quantity > 0)
    .map(position => {
      const ticker = position.portfolio.ticker;
      const currency = position.portfolio.currency;
      const current = {
        quantity: position.portfolio.quantity,
        averageCost: position.portfolio.averageCost,
        marketPrice: position.portfolio.marketPrice,
        stopLoss: position.bracket.stopLoss,
      };
      if (position.assetType === "mmf" || !position.sellable) {
        return {
          ticker, currency, current, addMoreAssessment: "not_assessed_without_purchase_size" as const,
          weightBasis: combinedBasisRequested ? "combined_myr_including_cash" as const : "native_currency_sleeve_including_cash" as const, quantityIncrement: null, feeProfile: "moomoo-my-2026-12",
          scenarios: [], limitation: "This holding is not eligible for equity-style trim or add scenarios.",
        };
      }
      if (current.marketPrice === null || !Number.isFinite(current.marketPrice) || current.marketPrice <= 0) {
        return {
          ticker, currency, current, addMoreAssessment: "not_assessed_without_purchase_size" as const,
          weightBasis: combinedBasisRequested ? "combined_myr_including_cash" as const : "native_currency_sleeve_including_cash" as const, quantityIncrement: null,
          scenarios: [], limitation: "A valid current market price is unavailable; scenario values are withheld.",
        };
      }
      const sleeve = report.currencies.find(item => item.currency === currency);
      const risk = report.risk.find(item => item.currency === currency)?.positions.find(item => item.ticker === ticker);
      const quantityIncrement = position.exitPlan?.configured ? position.exitPlan.lotSize : null;
      const comparison = comparePositionScenarios({
        currency,
        currentQuantity: current.quantity,
        averageCost: current.averageCost,
        currentPrice: current.marketPrice,
        stopLoss: current.stopLoss,
        proposedAddQuantity: null,
        purchaseFee: 0,
        cashAvailable: sleeve?.cash ?? 0,
        cashAfterProposedAdd: null,
        currencyPortfolioValue: sleeve?.totalValue ?? null,
        combinedPortfolioValueMyr: combinedBasisRequested ? report.combinedPortfolio.totalValueMyr : undefined,
        quantityIncrement,
        currentGrossLossAtStop: risk?.grossLoss ?? null,
        currentGainAtStop: risk?.gainAtStop ?? null,
        currentNetPnlAtStop: risk?.pnlAtStop ?? null,
        assetType: position.assetType === "etf" ? "etf" : "equity",
        usdMyr: scenarioFx,
      });
      const limitations: string[] = [
        "BUY_MORE is not assessed until a purchase quantity or budget is supplied.",
      ];
      if (quantityIncrement === null) limitations.push("REDUCE_25 is withheld because the broker/security quantity increment is unknown.");
      else limitations.push("REDUCE_25 uses the known " + quantityIncrement + "-unit increment and rounds the trim down; Moomoo MY estimated sell fees are deducted when complete. US stamp duty requires a valid USD/MYR quote.");
      if (risk?.provisional) limitations.push("Stop-risk figures are provisional because the underlying technical levels are provisional.");
      if (risk && risk.grossLoss === null) limitations.push("Cost-basis stop-risk values are unavailable because the report risk calculation is incomplete.");
      return {
        ticker, currency, current, addMoreAssessment: "not_assessed_without_purchase_size" as const,
        weightBasis: combinedBasisRequested ? "combined_myr_including_cash" as const : "native_currency_sleeve_including_cash" as const, quantityIncrement, feeProfile: "moomoo-my-2026-12",
        scenarios: comparison.scenarios, limitation: limitations.join(" "),
      };
    });
}

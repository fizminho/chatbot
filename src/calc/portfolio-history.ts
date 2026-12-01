export interface PortfolioValueSnapshot {
  snapshotDate: string;
  totalValue: number | null;
  netExternalFlow: number;
  completeness: "complete" | "incomplete" | "manual_data";
}

export interface PortfolioValueHistoryPoint extends PortfolioValueSnapshot {
  cumulativeExternalFlow: number | null;
  changeExcludingExternalFlows: number | null;
}

/**
 * Measures value change from the first complete recorded snapshot after ledger
 * activation, less net external deposits/withdrawals after that baseline.
 * This is an absolute currency amount, not a time-weighted or annualised return.
 */
export function enrichPortfolioValueHistory(
  snapshots: PortfolioValueSnapshot[],
): PortfolioValueHistoryPoint[] {
  const ordered = snapshots.slice().sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  const baselineIndex = ordered.findIndex(item =>
    item.totalValue !== null && item.completeness !== "incomplete" && Number.isFinite(item.totalValue)
  );
  if (baselineIndex < 0) {
    return ordered.map(item => ({
      ...item,
      cumulativeExternalFlow: null,
      changeExcludingExternalFlows: null,
    }));
  }
  const baseline = ordered[baselineIndex].totalValue!;
  let cumulativeExternalFlow = 0;
  return ordered.map((item, index) => {
    if (index > baselineIndex) cumulativeExternalFlow += item.netExternalFlow;
    const comparable = index >= baselineIndex && item.totalValue !== null &&
      item.completeness !== "incomplete" && Number.isFinite(item.totalValue);
    return {
      ...item,
      cumulativeExternalFlow: index >= baselineIndex ? cumulativeExternalFlow : null,
      changeExcludingExternalFlows: comparable
        ? item.totalValue! - baseline - cumulativeExternalFlow
        : null,
    };
  });
}

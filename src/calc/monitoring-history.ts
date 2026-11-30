export interface MonitoringSnapshot {
  asOfDate: string;
  closePrice: number | null;
  status: string;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  gainLockFloor: number | null;
  atr14: number | null;
  rsi14: number | null;
  signal: string | null;
}

export interface MonitoringChange {
  statusChange: string | null;
  closeChangePct: number | null;
  stopChange: "tightened" | "loosened" | "unchanged" | null;
  tp1Change: "raised" | "lowered" | "unchanged" | null;
  tp2Change: "raised" | "lowered" | "unchanged" | null;
}

/** Compare two dated daily snapshots; levels are compared in native instrument currency. */
export function compareMonitoringSnapshots(
  previous: MonitoringSnapshot | null,
  current: MonitoringSnapshot,
): MonitoringChange {
  if (!previous) return { statusChange: null, closeChangePct: null, stopChange: null, tp1Change: null, tp2Change: null };
  const direction = (before: number | null, after: number | null, higher: string, lower: string): string | null => {
    if (before === null || after === null) return null;
    if (after === before) return "unchanged";
    return after > before ? higher : lower;
  };
  return {
    statusChange: previous.status === current.status ? null : previous.status + " → " + current.status,
    closeChangePct: previous.closePrice !== null && previous.closePrice > 0 && current.closePrice !== null
      ? (current.closePrice / previous.closePrice - 1) * 100 : null,
    // A higher stop is tighter for a long position; a lower stop gives it more room.
    stopChange: direction(previous.stopLoss, current.stopLoss, "tightened", "loosened") as MonitoringChange["stopChange"],
    tp1Change: direction(previous.takeProfit1, current.takeProfit1, "raised", "lowered") as MonitoringChange["tp1Change"],
    tp2Change: direction(previous.takeProfit2, current.takeProfit2, "raised", "lowered") as MonitoringChange["tp2Change"],
  };
}

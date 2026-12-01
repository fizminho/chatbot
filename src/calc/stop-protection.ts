export type StopProtectionStatus =
  | "no_gain_lock"
  | "stop_unavailable"
  | "effective_stop_below_floor"
  | "effective_stop_at_or_above_floor";

export interface StopProtectionReview {
  gainLockFloor: number | null;
  effectiveStop: number | null;
  distanceToGainLockPerShare: number | null;
  distanceToGainLockPct: number | null;
  distanceToStopPerShare: number | null;
  distanceToStopPct: number | null;
  floorToStopGapPerShare: number | null;
  floorToStopGapTotal: number | null;
  status: StopProtectionStatus;
  enforcement: "advisory_only";
}

export function calculateStopProtectionReview(input: {
  currentPrice: number | null;
  gainLockFloor: number | null;
  effectiveStop: number | null;
  quantity: number;
}): StopProtectionReview {
  const valid = (value: number | null): value is number =>
    value !== null && Number.isFinite(value) && value > 0;
  const currentPrice = valid(input.currentPrice) ? input.currentPrice : null;
  const gainLockFloor = valid(input.gainLockFloor) ? input.gainLockFloor : null;
  const effectiveStop = valid(input.effectiveStop) ? input.effectiveStop : null;
  const quantity = Number.isFinite(input.quantity) && input.quantity > 0 ? input.quantity : 0;
  const distanceToGainLockPerShare = currentPrice !== null && gainLockFloor !== null
    ? currentPrice - gainLockFloor : null;
  const distanceToGainLockPct = distanceToGainLockPerShare !== null && currentPrice !== null
    ? distanceToGainLockPerShare / currentPrice * 100 : null;
  const distanceToStopPerShare = currentPrice !== null && effectiveStop !== null
    ? currentPrice - effectiveStop : null;
  const distanceToStopPct = distanceToStopPerShare !== null && currentPrice !== null
    ? distanceToStopPerShare / currentPrice * 100 : null;
  const floorToStopGapPerShare = gainLockFloor === null || effectiveStop === null
    ? null : Math.max(0, gainLockFloor - effectiveStop);
  const floorToStopGapTotal = floorToStopGapPerShare === null
    ? null : floorToStopGapPerShare * quantity;
  const status: StopProtectionStatus = gainLockFloor === null ? "no_gain_lock"
    : effectiveStop === null ? "stop_unavailable"
    : effectiveStop + Math.max(1, gainLockFloor) * 1e-10 < gainLockFloor
      ? "effective_stop_below_floor" : "effective_stop_at_or_above_floor";
  return {
    gainLockFloor,
    effectiveStop,
    distanceToGainLockPerShare,
    distanceToGainLockPct,
    distanceToStopPerShare,
    distanceToStopPct,
    floorToStopGapPerShare,
    floorToStopGapTotal,
    status,
    enforcement: "advisory_only",
  };
}

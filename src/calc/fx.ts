export interface CombinedMyrDisplay {
  usdTotal: number;
  myrTotal: number;
  usdConvertedMyr: number;
  combinedMyr: number;
  usdMyrRate: number;
}

/** Display-only conversion. Native-currency portfolio values are never mutated. */
export function calculateCombinedMyrDisplay(
  usdTotal: number | null,
  myrTotal: number | null,
  usdMyrRate: number | null,
): CombinedMyrDisplay | null {
  if (usdTotal === null || myrTotal === null || usdMyrRate === null) return null;
  if (![usdTotal, myrTotal, usdMyrRate].every(Number.isFinite) ||
      usdTotal < 0 || myrTotal < 0 || usdMyrRate <= 0 || usdMyrRate > 100) return null;
  const usdConvertedMyr = Math.round((usdTotal * usdMyrRate + Number.EPSILON) * 100) / 100;
  return {
    usdTotal,
    myrTotal,
    usdConvertedMyr,
    combinedMyr: Math.round((usdConvertedMyr + myrTotal + Number.EPSILON) * 100) / 100,
    usdMyrRate,
  };
}

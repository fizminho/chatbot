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

/** Daily FX quotes older than three calendar days are withheld from the combined estimate. */
export function isFxRateFresh(asOf: string, now = new Date(), maxAgeCalendarDays = 3): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(asOf) || !Number.isInteger(maxAgeCalendarDays) || maxAgeCalendarDays < 0) return false;
  const [year, month, day] = asOf.split("-").map(Number);
  const quoteDay = Date.UTC(year, month - 1, day);
  if (new Date(quoteDay).toISOString().slice(0, 10) !== asOf) return false;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageDays = Math.floor((today - quoteDay) / 86400000);
  return ageDays >= 0 && ageDays <= maxAgeCalendarDays;
}

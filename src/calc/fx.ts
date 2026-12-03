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
export function isFxRateFresh(asOf: string, now = new Date(), maxAgeCalendarDays = 3, timeZone = "UTC"): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isInteger(maxAgeCalendarDays) || maxAgeCalendarDays < 0) return false;
  const [year, month, day] = asOf.split("-").map(Number);
  const quoteDay = Date.UTC(year, month - 1, day);
  if (new Date(quoteDay).toISOString().slice(0, 10) !== asOf) return false;
  let todayText: string;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
    todayText = `${part("year")}-${part("month")}-${part("day")}`;
  } catch {
    return false;
  }
  const [todayYear, todayMonth, todayDate] = todayText.split("-").map(Number);
  const today = Date.UTC(todayYear, todayMonth - 1, todayDate);
  const ageDays = Math.floor((today - quoteDay) / 86400000);
  return ageDays >= 0 && ageDays <= maxAgeCalendarDays;
}


export interface CombinedBuyingPower {
  usdWallet: number;
  myrWallet: number;
  combinedMyr: number;
  available: number;
  currency: "USD" | "MYR";
  usdMyrRate: number;
}

/** Indicative cross-wallet buying power. Does not mutate or convert either wallet. */
export function calculateCombinedBuyingPower(
  wallets: { USD: number; MYR: number },
  usdMyrRate: number | null,
  currency: "USD" | "MYR",
): CombinedBuyingPower | null {
  if (![wallets.USD, wallets.MYR].every(Number.isFinite) ||
      usdMyrRate === null || !Number.isFinite(usdMyrRate) ||
      usdMyrRate <= 0 || usdMyrRate > 100) return null;
  const combinedMyr = Math.round((wallets.MYR + wallets.USD * usdMyrRate + Number.EPSILON) * 100) / 100;
  const available = currency === "MYR"
    ? combinedMyr
    : Math.round((combinedMyr / usdMyrRate + Number.EPSILON) * 100) / 100;
  return { usdWallet: wallets.USD, myrWallet: wallets.MYR, combinedMyr, available, currency, usdMyrRate };
}

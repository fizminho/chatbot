export type FreshnessStatus = "fresh" | "stale" | "unknown" | "not_applicable";

export interface MarketFreshness {
  status: FreshnessStatus;
  ageCalendarDays: number | null;
  missedTradingSessions: number | null;
  exchangeTimezone: string | null;
}

/** Count completed weekdays after the candle date in the exchange timezone.
 * A 18:00 local cutoff avoids treating an in-progress session as missed.
 * The two-session threshold tolerates a single exchange holiday.
 */
export function assessMarketFreshness(
  asOf: string | null,
  exchangeTimezone: string | null,
  now: Date,
): MarketFreshness {
  if (!asOf) return { status: "unknown", ageCalendarDays: null, missedTradingSessions: null, exchangeTimezone };
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(asOf) || !Number.isFinite(now.getTime())) {
    return { status: "unknown", ageCalendarDays: null, missedTradingSessions: null, exchangeTimezone };
  }
  const zone = exchangeTimezone || "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const get = (key: string) => parts.find(part => part.type === key)?.value ?? "";
    const today = `${get("year")}-${get("month")}-${get("day")}`;
    const hour = Number(get("hour"));
    const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    if (!Number.isFinite(asOfMs) || asOfMs > todayMs) {
      return { status: "unknown", ageCalendarDays: null, missedTradingSessions: null, exchangeTimezone: zone };
    }
    const ageCalendarDays = Math.floor((todayMs - asOfMs) / 86400000);
    const finalDate = hour >= 18 ? todayMs : todayMs - 86400000;
    let missedTradingSessions = 0;
    for (let day = asOfMs + 86400000; day <= finalDate; day += 86400000) {
      const weekday = new Date(day).getUTCDay();
      if (weekday !== 0 && weekday !== 6) missedTradingSessions++;
    }
    return {
      status: missedTradingSessions >= 2 ? "stale" : "fresh",
      ageCalendarDays,
      missedTradingSessions,
      exchangeTimezone: zone,
    };
  } catch {
    return { status: "unknown", ageCalendarDays: null, missedTradingSessions: null, exchangeTimezone: zone };
  }
}

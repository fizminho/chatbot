export type DataFreshnessStatus = "pass" | "stale" | "unavailable";

export interface DataFreshnessResult {
  status: DataFreshnessStatus;
  sessionSkew: number | null;
  providerSessionDate: string | null;
  latestSessionDate: string | null;
}

function sessionDate(value: string | null | undefined, timezone: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.toISOString().slice(0, 10) === value ? value : null;
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return null;
  }
}

function weekdaySessionDistance(left: string, right: string): number | null {
  const parse = (value: string): Date | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return Number.isFinite(date.getTime()) ? date : null;
  };
  const a = parse(left), b = parse(right);
  if (!a || !b) return null;
  const start = a <= b ? a : b;
  const end = a <= b ? b : a;
  let distance = 0;
  const cursor = new Date(start);
  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) distance++;
  }
  return distance;
}

/**
 * Compares the provider quote session with the latest Yahoo daily candle.
 * Exact session-date equality is required. Weekday distance is diagnostic only;
 * exchange holidays are not needed to decide the gate.
 */
export function evaluateDataFreshness(
  providerAsOf: string | null | undefined,
  latestCandleDate: string | null | undefined,
  timezone: string | null,
): DataFreshnessResult {
  const providerSessionDate = sessionDate(providerAsOf, timezone);
  const latestSessionDate = latestCandleDate ? sessionDate(latestCandleDate, timezone) : null;
  if (!providerSessionDate || !latestSessionDate) {
    return { status: "unavailable", sessionSkew: null, providerSessionDate, latestSessionDate };
  }
  const sessionSkew = weekdaySessionDistance(providerSessionDate, latestSessionDate);
  if (sessionSkew === null) {
    return { status: "unavailable", sessionSkew: null, providerSessionDate, latestSessionDate };
  }
  return {
    status: providerSessionDate === latestSessionDate ? "pass" : "stale",
    sessionSkew,
    providerSessionDate,
    latestSessionDate,
  };
}

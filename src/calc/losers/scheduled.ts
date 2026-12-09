export function countWeekdaySessions(startDate: string, endDate: string): number {
  const valid = (value: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
  };
  if (!valid(startDate) || !valid(endDate) || endDate <= startDate) return 0;
  const cursor = new Date(startDate + "T00:00:00Z");
  const end = new Date(endDate + "T00:00:00Z");
  let sessions = 0;
  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) sessions++;
  }
  return sessions;
}

export function expectedCompletedSessionDate(market: "US" | "MY", malaysiaAsOfDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(malaysiaAsOfDate)) return null;
  const parsed = Date.parse(malaysiaAsOfDate + "T00:00:00Z");
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0,10) !== malaysiaAsOfDate) return null;
  const date = new Date(parsed);
  if (market === "MY" && date.getUTCDay() !== 0 && date.getUTCDay() !== 6) return malaysiaAsOfDate;
  do {
    date.setUTCDate(date.getUTCDate() - 1);
  } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
  return date.toISOString().slice(0,10);
}

/** Count actual observed exchange sessions after a decision date, excluding dates beyond the completed-session cutoff. */
export function countObservedTradingSessionsSinceDrop(sessionDates: string[], dropDate: string, throughDate: string | null): number {
  const valid = (value: string): boolean => {
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
    const parsed = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
  };
  if (!valid(dropDate) || !throughDate || !valid(throughDate) || throughDate <= dropDate) return 0;
  return new Set(sessionDates.filter(date => valid(date) && date > dropDate && date <= throughDate)).size;
}

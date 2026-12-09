import { describe, expect, it } from "vitest";
import { countObservedTradingSessionsSinceDrop } from "../src/calc/losers/scheduled";

describe("Daily Losers observed exchange-session counting", () => {
  it("counts actual sessions rather than weekdays, excluding holidays and weekends absent from market data", () => {
    expect(countObservedTradingSessionsSinceDrop(
      ["2026-12-04", "2026-12-07", "2026-12-09", "2026-12-10"],
      "2026-12-04",
      "2026-12-09",
    )).toBe(2);
  });

  it("does not count the decision session or dates beyond the completed-session cutoff", () => {
    expect(countObservedTradingSessionsSinceDrop(
      ["2026-12-08", "2026-12-09", "2026-12-10"],
      "2026-12-08",
      "2026-12-09",
    )).toBe(1);
  });

  it("fails closed when dates are invalid or no completed-session cutoff exists", () => {
    expect(countObservedTradingSessionsSinceDrop(["2026-12-09"], "bad-date", "2026-12-10")).toBe(0);
    expect(countObservedTradingSessionsSinceDrop(["2026-12-09"], "2026-12-08", null)).toBe(0);
  });
});

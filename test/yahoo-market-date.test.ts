import { describe, expect, it } from "vitest";
import { yahooCandleDate } from "../src/data/yahoo";

describe("Yahoo daily candle date", () => {
  it("uses the Bursa exchange date rather than the previous UTC date", () => {
    const timestamp = Date.parse("2026-11-29T16:00:00Z") / 1000;
    expect(yahooCandleDate(timestamp, "Asia/Kuala_Lumpur")).toBe("2026-11-30");
  });

  it("uses the New York exchange date", () => {
    const timestamp = Date.parse("2026-11-30T05:00:00Z") / 1000;
    expect(yahooCandleDate(timestamp, "America/New_York")).toBe("2026-11-30");
  });

  it("falls back to UTC only when exchange timezone is unavailable", () => {
    const timestamp = Date.parse("2026-11-30T00:00:00Z") / 1000;
    expect(yahooCandleDate(timestamp, null)).toBe("2026-11-30");
  });
});

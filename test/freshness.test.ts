import { describe, expect, it } from "vitest";
import { assessMarketFreshness } from "../src/calc/freshness";

describe("exchange-aware market freshness", () => {
  it("keeps a US Monday close fresh on Tuesday morning in New York", () => {
    const result = assessMarketFreshness("2026-11-30", "America/New_York", new Date("2026-12-01T13:00:00Z"));
    expect(result.status).toBe("fresh");
    expect(result.missedTradingSessions).toBe(0);
  });

  it("flags a Bursa Friday candle after two completed weekday sessions", () => {
    const result = assessMarketFreshness("2026-11-27", "Asia/Kuala_Lumpur", new Date("2026-12-01T13:00:00Z"));
    expect(result.status).toBe("stale");
    expect(result.missedTradingSessions).toBe(2);
    expect(result.ageCalendarDays).toBe(4);
  });

  it("does not count weekends as missed sessions", () => {
    const result = assessMarketFreshness("2026-11-27", "Asia/Kuala_Lumpur", new Date("2026-11-30T05:00:00Z"));
    expect(result.status).toBe("fresh");
    expect(result.missedTradingSessions).toBe(0);
  });

  it("tolerates one weekday exchange holiday", () => {
    const result = assessMarketFreshness("2026-11-27", "Asia/Kuala_Lumpur", new Date("2026-11-30T13:00:00Z"));
    expect(result.status).toBe("fresh");
    expect(result.missedTradingSessions).toBe(1);
  });

  it("returns unknown for undated or invalid observations", () => {
    expect(assessMarketFreshness(null, "Asia/Kuala_Lumpur", new Date()).status).toBe("unknown");
    expect(assessMarketFreshness("not-a-date", "Asia/Kuala_Lumpur", new Date()).status).toBe("unknown");
  });
});

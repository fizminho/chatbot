import { describe, expect, it } from "vitest";
import { calculateDecisionOutcomes } from "../../src/calc/decision/outcomes";

function candles(count: number, start = "2026-01-01") {
  const result = [];
  const cursor = new Date(start + "T00:00:00Z");
  for (let i=0; i<count; i++) {
    cursor.setUTCDate(cursor.getUTCDate()+1);
    const close = 100+i;
    result.push({ date: cursor.toISOString().slice(0,10), open: close, high: close+3, low: close-4, close });
  }
  return result;
}

describe("decision forward outcomes", () => {
  it("resolves only completed 5, 20 and 60 trading-bar horizons", () => {
    const result = calculateDecisionOutcomes({
      asOfDate:"2026-01-01", decisionClose:100, stop:95, tp1:105, tp2:120,
      candles:candles(60), resolvedAt:"2026-04-01T00:00:00.000Z",
    });
    expect(result.map(item=>item.horizonDays)).toEqual([5,20,60]);
    expect(result[0].fwdReturnPct).toBeCloseTo(4, 10);
    expect(result[0].maePct).toBeCloseTo(-4, 10);
    expect(result[0].mfePct).toBeCloseTo(7, 10);
    expect(result[0]).toMatchObject({ stopHit:false, tp1Hit:true, tp2Hit:false, stopRegret10:null });
    expect(result[1].stopRegret10).toBe(false);
  });

  it("flags a stop hit followed by a later close above entry within ten sessions", () => {
    const result = calculateDecisionOutcomes({
      asOfDate:"2026-01-01", decisionClose:100, stop:98, tp1:null, tp2:null,
      candles:candles(20),
    });
    expect(result[0].stopRegret10).toBeNull();
    expect(result[1].stopRegret10).toBe(true);
  });

  it("uses only bars strictly after the decision date and their highs/lows", () => {
    const result = calculateDecisionOutcomes({
      asOfDate:"2026-01-01", decisionClose:100, stop:90, tp1:102, tp2:115,
      candles:[
        {date:"2026-01-01",high:200,low:1,close:100},
        ...candles(5),
      ],
    });
    expect(result).toHaveLength(1);
    expect(result[0].tp1Hit).toBe(true);
    expect(result[0].tp2Hit).toBe(false);
  });

  it("does not resolve incomplete horizons or accept invalid candles", () => {
    expect(calculateDecisionOutcomes({
      asOfDate:"2026-01-01", decisionClose:100, stop:null, tp1:null, tp2:null,
      candles:candles(4),
    })).toEqual([]);
    expect(calculateDecisionOutcomes({
      asOfDate:"2026-01-01", decisionClose:0, stop:null, tp1:null, tp2:null,
      candles:candles(60),
    })).toEqual([]);
  });
});

import type { Candle } from "../../src/calc/indicators";

function datedCandle(index: number, close: number, previousClose: number | null, volume = 1_000, spread = 0.6): Candle {
  const open = previousClose ?? close;
  return {
    date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
    open,
    high: Math.max(open, close) + spread,
    low: Math.min(open, close) - spread,
    close,
    volume,
  };
}

function trend(count: number, direction: 1 | -1, start = 100, step = 0.25): Candle[] {
  const result: Candle[] = [];
  let previous: number | null = null;
  for (let i = 0; i < count; i++) {
    const close = start + direction * step * i;
    result.push(datedCandle(i, close, previous));
    previous = close;
  }
  return result;
}

export const decisionScenarios = {
  steadyUptrend: trend(160, 1, 80, 0.25),
  steadyDowntrend: trend(160, -1, 160, 0.25),
  sidewaysRange: Array.from({ length: 160 }, (_, i, rows) => {
    const close = 100 + Math.sin(i * 0.55) * 1.2;
    const previous = i === 0 ? null : 100 + Math.sin((i - 1) * 0.55) * 1.2;
    return datedCandle(i, close, previous, 1_000, 0.35);
  }),
  gapDownHighVolume: (() => {
    const rows = trend(160, 1, 80, 0.2);
    const previous = rows[158].close;
    const open = previous * 0.90;
    const close = previous * 0.91;
    rows[159] = {
      date: rows[159].date,
      open,
      high: open + 0.25,
      low: close - 1.25,
      close,
      volume: 6_000,
    };
    return rows;
  })(),
  capitulationThenBounce: (() => {
    const rows = trend(140, 1, 80, 0.2);
    let previous = rows[139].close;
    for (let i = 140; i < 145; i++) {
      const close = previous * 0.975;
      rows.push(datedCandle(i, close, previous, 5_000, 1.1));
      previous = close;
    }
    for (let i = 145; i < 152; i++) {
      const close = previous * 1.012;
      rows.push(datedCandle(i, close, previous, 1_400, 0.8));
      previous = close;
    }
    return rows;
  })(),
  thresholdHover: Array.from({ length: 100 }, (_, i) => {
    const close = 100 + (i % 2 === 0 ? -0.12 : 0.12);
    const previous = i === 0 ? null : 100 + ((i - 1) % 2 === 0 ? -0.12 : 0.12);
    return datedCandle(i, close, previous, 1_000, 0.3);
  }),
} satisfies Record<string, Candle[]>;

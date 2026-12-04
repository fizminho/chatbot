import type { Candle } from "./indicators";

export interface ConfirmedSwingLevel {
  index: number;
  price: number;
}

export interface SwingStructure {
  swingHighs60: ConfirmedSwingLevel[];
  swingLows60: ConfirmedSwingLevel[];
  confirmedHigherLow: number | null;
  priorHigh20: number | null;
  priorLow20: number | null;
}

/** Fractal pivots are only emitted after the requested number of right-hand bars has closed. */
export function findConfirmedSwingLevels(
  candles: Candle[],
  lookback = 2,
  period = 60,
): SwingStructure {
  if (!Number.isInteger(lookback) || lookback < 1 || !Number.isInteger(period) || period < lookback * 2 + 1) {
    throw new Error("Swing structure lookback and period are invalid.");
  }
  const swingHighs60: ConfirmedSwingLevel[] = [];
  const swingLows60: ConfirmedSwingLevel[] = [];
  const start = Math.max(lookback, candles.length - period);
  const end = candles.length - lookback;
  for (let index = start; index < end; index++) {
    const candle = candles[index];
    const left = candles.slice(index - lookback, index);
    const right = candles.slice(index + 1, index + lookback + 1);
    if (left.length !== lookback || right.length !== lookback) continue;
    if (left.every(item => candle.high > item.high) && right.every(item => candle.high >= item.high)) {
      swingHighs60.push({ index, price: candle.high });
    }
    if (left.every(item => candle.low < item.low) && right.every(item => candle.low <= item.low)) {
      swingLows60.push({ index, price: candle.low });
    }
  }
  let confirmedHigherLow: number | null = null;
  for (let index = swingLows60.length - 1; index >= 1; index--) {
    if (swingLows60[index].price > swingLows60[index - 1].price) {
      confirmedHigherLow = swingLows60[index].price;
      break;
    }
  }
  const previous20 = candles.length >= 21 ? candles.slice(-21, -1) : [];
  return {
    swingHighs60,
    swingLows60,
    confirmedHigherLow,
    priorHigh20: previous20.length === 20 ? Math.max(...previous20.map(item => item.high)) : null,
    priorLow20: previous20.length === 20 ? Math.min(...previous20.map(item => item.low)) : null,
  };
}

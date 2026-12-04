export interface Candle {
  date?: string;
  timestamp?: number;
  open?: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface TrendRuleEvidence { key: string; label: string; observation: string; threshold: string; direction: "bullish" | "bearish" | "neutral" | "unavailable"; }
export interface AdaptiveTrendAssessment {
  status: "standard" | "provisional" | "pending";
  label: "Positive" | "Neutral" | "Negative" | null;
  bullishCount: number;
  bearishCount: number;
  rules: TrendRuleEvidence[];
  ruleAgreement: "weak" | "moderate" | "strong" | "unavailable";
  agreementDetail: string;
  recovery: {
    status: "improving" | "not_improving" | "insufficient";
    rsiImproving: boolean | null;
    vwapReclaimed: boolean | null;
    higherSwingLow: boolean | null;
    improvingCount: number;
    availableCount: number;
  };
}

export interface AdaptiveIndicatorSnapshot {
  mode: "standard" | "limited_history" | "ipo_early_stage";
  maturityStage: "ipo_discovery" | "early_technical" | "developing" | "mature";
  confidence: "standard" | "moderate" | "low" | "very_low";
  anchoredVwap: number | null;
  aboveVwapSessions: number | null;
  higherSwingLow: boolean | null;
  listingDayHigh: number | null;
  listingDayLow: number | null;
  atr: number | null;
  atrPeriod: number | null;
  rsi: number | null;
  rsiPeriod: number | null;
  swingLow: number | null;
  swingHigh: number | null;
  swingPeriod: number | null;
  trend?: AdaptiveTrendAssessment;
}

export interface IndicatorSnapshot {
  asOfClose: number | null;
  adaptive: AdaptiveIndicatorSnapshot;
  sma: { 10: number | null; 20: number | null; 30: number | null; 60: number | null };
  ema: { 10: number | null; 20: number | null; 30: number | null; 60: number | null };
  rsi14: number | null;
  bollinger20: { middle: number | null; upper: number | null; lower: number | null };
  atr14: number | null;
  atrPct: number | null;
  swing20: { low: number | null; high: number | null };
  signal: { bullishCount: number; bearishCount: number; label: "Positive" | "Neutral" | "Negative" | null; rules?: TrendRuleEvidence[] };
  barsAvailable: number;
}

function validate(candles: Candle[]): void {
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (![c.high, c.low, c.close].every(Number.isFinite) ||
        c.low <= 0 || c.high <= 0 || c.close <= 0 || c.high < c.low ||
        (c.open !== undefined && (!Number.isFinite(c.open) || c.open <= 0 || c.open < c.low || c.open > c.high)) ||
        (c.volume !== undefined && (!Number.isFinite(c.volume) || c.volume < 0))) {
      throw new Error(`Invalid OHLC candle at index ${i}`);
    }
  }
}

function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const sample = values.slice(-period);
  return sample.reduce((sum, value) => sum + value, 0) / period;
}

function ema(values: number[], period: number): number | null {
  if (values.length < period) return null;
  let current = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i++) current = (values[i] * alpha) + (current * (1 - alpha));
  return current;
}

function rsiWilder(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let averageGain = gain / period;
  let averageLoss = loss / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    averageGain = ((averageGain * (period - 1)) + Math.max(change, 0)) / period;
    averageLoss = ((averageLoss * (period - 1)) + Math.max(-change, 0)) / period;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  if (averageGain === 0) return 0;
  return 100 - (100 / (1 + (averageGain / averageLoss)));
}

function atrWilder(candles: Candle[], period = 14): number | null {
  if (candles.length < period) return null;
  const ranges = candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const previousClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - previousClose), Math.abs(c.low - previousClose));
  });
  let current = ranges.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (let i = period; i < ranges.length; i++) current = ((current * (period - 1)) + ranges[i]) / period;
  return current;
}

function bollinger(values: number[], period = 20, deviations = 2) {
  if (values.length < period) return { middle: null, upper: null, lower: null };
  const sample = values.slice(-period);
  const mean = sample.reduce((sum, value) => sum + value, 0) / period;
  const variance = sample.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / period;
  const width = deviations * Math.sqrt(variance);
  return { middle: mean, upper: mean + width, lower: mean - width };
}

/** Input candles must be ordered oldest to newest. Missing lookback data returns null. */
export function calculateIndicators(candles: Candle[]): IndicatorSnapshot {
  validate(candles);
  const closes = candles.map(c => c.close);
  const last = closes.length ? closes[closes.length - 1] : null;
  const smaValues = { 10: sma(closes, 10), 20: sma(closes, 20), 30: sma(closes, 30), 60: sma(closes, 60) };
  const emaValues = { 10: ema(closes, 10), 20: ema(closes, 20), 30: ema(closes, 30), 60: ema(closes, 60) };
  const bands = bollinger(closes);
  const atr = atrWilder(candles);
  const swingBars = candles.slice(-20);
  const swingLow = swingBars.length === 20 ? Math.min(...swingBars.map(c => c.low)) : null;
  const swingHigh = swingBars.length === 20 ? Math.max(...swingBars.map(c => c.high)) : null;

  let bullishCount = 0;
  let bearishCount = 0;
  if (last !== null) {
    const rsi = rsiWilder(closes);
    if (rsi !== null) {
      if (rsi < 30) bullishCount++;
      if (rsi > 70) bearishCount++;
    }
    if (smaValues[20] !== null) {
      if (last > smaValues[20]) bullishCount++;
      else if (last < smaValues[20]) bearishCount++;
    }
    if (smaValues[60] !== null) {
      if (last > smaValues[60]) bullishCount++;
      else if (last < smaValues[60]) bearishCount++;
    }
    if (bands.lower !== null && last < bands.lower) bullishCount++;
    if (bands.upper !== null && last > bands.upper) bearishCount++;
  }
  const standardRules: TrendRuleEvidence[] = [
    { key: "rsi14", label: "RSI(14)", observation: rsiWilder(closes) === null ? "Unavailable" : rsiWilder(closes)!.toFixed(1), threshold: "<30 bullish · >70 bearish", direction: rsiWilder(closes) === null ? "unavailable" : rsiWilder(closes)! < 30 ? "bullish" : rsiWilder(closes)! > 70 ? "bearish" : "neutral" },
    { key: "sma20", label: "Close vs SMA20", observation: smaValues[20] === null ? "Unavailable" : "Close " + last!.toFixed(2) + " · SMA20 " + smaValues[20]!.toFixed(2), threshold: "Above bullish · below bearish", direction: smaValues[20] === null ? "unavailable" : last! > smaValues[20]! ? "bullish" : last! < smaValues[20]! ? "bearish" : "neutral" },
    { key: "sma60", label: "Close vs SMA60", observation: smaValues[60] === null ? "Unavailable" : "Close " + last!.toFixed(2) + " · SMA60 " + smaValues[60]!.toFixed(2), threshold: "Above bullish · below bearish", direction: smaValues[60] === null ? "unavailable" : last! > smaValues[60]! ? "bullish" : last! < smaValues[60]! ? "bearish" : "neutral" },
    { key: "bollinger20", label: "Bollinger(20)", observation: bands.lower === null ? "Unavailable" : "Close " + last!.toFixed(2) + " · range " + bands.lower!.toFixed(2) + " to " + bands.upper!.toFixed(2), threshold: "Below lower bullish · above upper bearish", direction: bands.lower === null ? "unavailable" : last! < bands.lower! ? "bullish" : last! > bands.upper! ? "bearish" : "neutral" },
  ];
  const hasSignalInputs = last !== null && rsiWilder(closes) !== null && smaValues[20] !== null && smaValues[60] !== null && bands.lower !== null;
  const label = !hasSignalInputs ? null : bullishCount > bearishCount ? "Positive" : bearishCount > bullishCount ? "Negative" : "Neutral";

  const bars = candles.length;
  const adaptiveMode = bars >= 20 ? "standard" : bars >= 5 ? "limited_history" : "ipo_early_stage";
  const atrPeriod = bars >= 20 ? 14 : bars >= 15 ? 10 : bars >= 10 ? 7 : bars >= 5 ? 5 : null;
  const swingPeriod = bars >= 20 ? 20 : bars >= 15 ? 15 : bars >= 10 ? 10 : bars >= 5 ? 5 : null;
  const rsiPeriod = bars >= 20 ? 14 : bars >= 15 ? 14 : bars >= 10 ? 7 : bars >= 6 ? 5 : null;
  const adaptiveSwing = swingPeriod === null ? [] : candles.slice(-swingPeriod);
  const totalVolume = candles.reduce((sum, candle) => sum + (candle.volume !== undefined && Number.isFinite(candle.volume) && candle.volume > 0 ? candle.volume : 0), 0);
  const anchoredVwap = totalVolume > 0 && candles.every(candle => candle.volume !== undefined && Number.isFinite(candle.volume))
    ? candles.reduce((sum, candle) => sum + (((candle.high + candle.low + candle.close) / 3) * (candle.volume ?? 0)), 0) / totalVolume
    : null;
  let aboveVwapSessions: number | null = null;
  if (anchoredVwap !== null) {
    aboveVwapSessions = 0;
    for (let i = candles.length - 1; i >= 0 && candles[i].close > anchoredVwap; i--) aboveVwapSessions++;
  }
  const higherSwingLow = candles.length >= 10
    ? Math.min(...candles.slice(-5).map(candle => candle.low)) >
      Math.min(...candles.slice(-10, -5).map(candle => candle.low))
    : null;
  const adaptiveRsi = rsiPeriod === null ? null : rsiWilder(closes, rsiPeriod);
  const provisionalRules: TrendRuleEvidence[] = [
    { key: "adaptive_rsi", label: "RSI(" + (rsiPeriod ?? "N/A") + ")", observation: adaptiveRsi === null ? "Unavailable" : adaptiveRsi.toFixed(1), threshold: "<45 bearish · >55 bullish", direction: adaptiveRsi === null ? "unavailable" : adaptiveRsi > 55 ? "bullish" : adaptiveRsi < 45 ? "bearish" : "neutral" },
    { key: "anchored_vwap", label: "Close vs anchored VWAP", observation: anchoredVwap === null || last === null ? "Unavailable" : "Close " + last.toFixed(2) + " · VWAP " + anchoredVwap.toFixed(2), threshold: "Above bullish · below bearish", direction: anchoredVwap === null || last === null ? "unavailable" : last > anchoredVwap ? "bullish" : last < anchoredVwap ? "bearish" : "neutral" },
    { key: "higher_swing_low", label: "Higher swing low", observation: higherSwingLow === null ? "Unavailable" : higherSwingLow ? "Yes" : "No", threshold: "Yes bullish · no bearish", direction: higherSwingLow === null ? "unavailable" : higherSwingLow ? "bullish" : "bearish" },
  ];
  const availableRules = provisionalRules.filter(rule => rule.direction !== "unavailable");
  const provisionalBullish = availableRules.filter(rule => rule.direction === "bullish").length;
  const provisionalBearish = availableRules.filter(rule => rule.direction === "bearish").length;
  const provisionalLabel = availableRules.length < 2 ? null : provisionalBullish > provisionalBearish ? "Positive" : provisionalBearish > provisionalBullish ? "Negative" : "Neutral";
  const trendStatus: AdaptiveTrendAssessment["status"] = label !== null ? "standard"
    : bars >= 10 && provisionalLabel !== null ? "provisional" : "pending";
  const trendLabel = trendStatus === "standard" ? label : trendStatus === "provisional" ? provisionalLabel : null;
  const trendRules = trendStatus === "standard" ? standardRules : provisionalRules;
  const trendBullish = trendStatus === "standard" ? bullishCount : provisionalBullish;
  const trendBearish = trendStatus === "standard" ? bearishCount : provisionalBearish;
  const directionalRules = trendRules.filter(rule => rule.direction === "bullish" || rule.direction === "bearish");
  const matchingRules = trendLabel === "Positive" ? directionalRules.filter(rule => rule.direction === "bullish").length
    : trendLabel === "Negative" ? directionalRules.filter(rule => rule.direction === "bearish").length
    : trendLabel === "Neutral" ? directionalRules.filter(rule => rule.direction === "neutral").length : 0;
  const ruleAgreement: AdaptiveTrendAssessment["ruleAgreement"] = trendStatus === "pending" || directionalRules.length < 2
    ? "unavailable" : matchingRules >= 3 ? "strong" : matchingRules === 2 ? "moderate" : "weak";
  const agreementDetail = trendStatus === "pending" ? "Insufficient rules to grade agreement."
    : matchingRules + " of " + directionalRules.length + " directional rules agree; indicators may be correlated and are not independent votes.";
  const previousAdaptiveRsi = rsiPeriod === null || closes.length < (rsiPeriod + 2)
    ? null : rsiWilder(closes.slice(0, -1), rsiPeriod);
  const rsiImproving = adaptiveRsi === null || previousAdaptiveRsi === null ? null : adaptiveRsi > previousAdaptiveRsi;
  const vwapReclaimed = anchoredVwap === null || last === null ? null : last > anchoredVwap;
  const recoverySignals = [rsiImproving, vwapReclaimed, higherSwingLow].filter(value => value !== null);
  const improvingCount = recoverySignals.filter(Boolean).length;
  const recoveryStatus: AdaptiveTrendAssessment["recovery"]["status"] = recoverySignals.length < 2
    ? "insufficient" : improvingCount >= 2 ? "improving" : "not_improving";
  const trend: AdaptiveTrendAssessment = {
    status: trendStatus, label: trendLabel, bullishCount: trendBullish, bearishCount: trendBearish, rules: trendRules,
    ruleAgreement, agreementDetail,
    recovery: { status: recoveryStatus, rsiImproving, vwapReclaimed, higherSwingLow, improvingCount, availableCount: recoverySignals.length },
  };
  const adaptive: AdaptiveIndicatorSnapshot = {
    mode: adaptiveMode,
    maturityStage: bars >= 60 ? "mature" : bars >= 20 ? "developing" : bars >= 10 ? "early_technical" : "ipo_discovery",
    confidence: bars >= 20 ? "standard" : bars >= 15 ? "moderate" : bars >= 10 ? "low" : "very_low",
    anchoredVwap,
    aboveVwapSessions,
    higherSwingLow,
    listingDayHigh: candles[0]?.high ?? null,
    listingDayLow: candles[0]?.low ?? null,
    atr: atrPeriod === null ? null : atrWilder(candles, atrPeriod),
    atrPeriod,
    rsi: rsiPeriod === null ? null : rsiWilder(closes, rsiPeriod),
    rsiPeriod,
    swingLow: adaptiveSwing.length ? Math.min(...adaptiveSwing.map(c => c.low)) : null,
    swingHigh: adaptiveSwing.length ? Math.max(...adaptiveSwing.map(c => c.high)) : null,
    swingPeriod,
    trend,
  };

  return {
    asOfClose: last,
    adaptive,
    sma: smaValues,
    ema: emaValues,
    rsi14: rsiWilder(closes),
    bollinger20: bands,
    atr14: atr,
    atrPct: atr === null || last === null || last === 0 ? null : (atr / last) * 100,
    swing20: { low: swingLow, high: swingHigh },
    signal: { bullishCount, bearishCount, label, rules: standardRules },
    barsAvailable: candles.length,
  };
}

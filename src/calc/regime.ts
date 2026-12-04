export type MarketRegime = "UNKNOWN" | "TREND_UP" | "TREND_DOWN" | "RANGE" | "TRANSITION";

export interface RegimeInput {
  barsAvailable: number;
  adx14: number | null;
  sma20SlopeAtr: number | null;
  close: number | null;
  sma60: number | null;
  bbWidthPercentile: number | null;
  atrPctPercentile: number | null;
}

export interface RegimeAssessment {
  regime: MarketRegime;
  candidate: MarketRegime;
  previousCandidate: MarketRegime | null;
  confirmed: boolean;
  highVol: boolean | null;
}

function rawRegime(input: RegimeInput): MarketRegime {
  if (input.barsAvailable < 40 || input.adx14 === null || input.sma20SlopeAtr === null ||
      input.close === null || input.sma60 === null) return "UNKNOWN";
  if (input.adx14 >= 25 && input.sma20SlopeAtr > 0 && input.close > input.sma60) return "TREND_UP";
  if (input.adx14 >= 25 && input.sma20SlopeAtr < 0 && input.close < input.sma60) return "TREND_DOWN";
  if (input.adx14 < 20 && input.bbWidthPercentile !== null && input.bbWidthPercentile <= 40) return "RANGE";
  return "TRANSITION";
}

export function regimeInputFromIndicators(snapshot: import("./indicators-v2").IndicatorSnapshotV2): RegimeInput {
  return {
    barsAvailable: snapshot.barsAvailable,
    adx14: snapshot.adx14,
    sma20SlopeAtr: snapshot.sma20SlopeAtr,
    close: snapshot.close,
    sma60: snapshot.sma60,
    bbWidthPercentile: snapshot.bbWidthPercentile,
    atrPctPercentile: snapshot.atrPctPercentile,
  };
}

/** Require the same raw classification on two consecutive closes before changing regime. */
export function classifyRegime(current: RegimeInput, previous?: RegimeInput | null): RegimeAssessment {
  const candidate = rawRegime(current);
  const previousCandidate = previous ? rawRegime(previous) : null;
  const confirmed = candidate !== "UNKNOWN" && previousCandidate === candidate;
  const regime: MarketRegime = candidate === "UNKNOWN" ? "UNKNOWN" : confirmed ? candidate
    : previousCandidate !== null && previousCandidate !== "UNKNOWN" ? previousCandidate : "UNKNOWN";
  return {
    regime,
    candidate,
    previousCandidate,
    confirmed,
    highVol: current.atrPctPercentile === null ? null : current.atrPctPercentile >= 80,
  };
}

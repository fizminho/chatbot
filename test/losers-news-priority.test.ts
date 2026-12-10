import { describe, expect, it } from "vitest";
import { rankLoserNewsCandidates, type LoserNewsCandidate } from "../src/news/losers";

const candidate = (
  ticker: string,
  researchScore: number | undefined,
  market: "US" | "MY" = "US",
): LoserNewsCandidate => ({
  ticker,
  name: ticker,
  market,
  dropCause: "gap_event",
  residualZ: -2.4,
  researchScore,
});

describe("Daily Losers news-budget priority", () => {
  it("ranks by deterministic research score, not provider input order", () => {
    const input = [
      candidate("LOW", 12),
      candidate("HIGH", 75),
      candidate("MID", 38),
    ];

    expect(rankLoserNewsCandidates(input).map((item) => item.ticker))
      .toEqual(["HIGH", "MID", "LOW"]);
    expect(input.map((item) => item.ticker)).toEqual(["LOW", "HIGH", "MID"]);
  });

  it("uses ticker and market as deterministic tie-breakers", () => {
    const input = [
      candidate("ZZZ", 50, "MY"),
      candidate("BBB", 50, "US"),
      candidate("AAA", 50, "US"),
    ];

    expect(rankLoserNewsCandidates(input).map((item) => item.ticker))
      .toEqual(["AAA", "BBB", "ZZZ"]);
  });

  it("places missing or non-finite scores after scored candidates", () => {
    const input = [
      candidate("MISSING", undefined),
      candidate("NAN", Number.NaN),
      candidate("SCORED", 0),
    ];

    expect(rankLoserNewsCandidates(input).map((item) => item.ticker))
      .toEqual(["SCORED", "MISSING", "NAN"]);
  });
});

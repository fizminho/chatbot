import { describe, expect, it } from "vitest";
import { calculateCombinedBuyingPower } from "./fx";

describe("combined USD/MYR buying power", () => {
  it("converts both wallets to MYR without changing either balance", () => {
    const wallets = { USD: 100, MYR: 200 };
    const result = calculateCombinedBuyingPower(wallets, 4.4, "MYR");
    expect(result?.combinedMyr).toBe(640);
    expect(result?.available).toBe(640);
    expect(wallets).toEqual({ USD: 100, MYR: 200 });
  });

  it("converts the combined wallet value into USD for a US ticker", () => {
    const result = calculateCombinedBuyingPower({ USD: 100, MYR: 220 }, 4.4, "USD");
    expect(result?.combinedMyr).toBe(660);
    expect(result?.available).toBe(150);
  });

  it("allows a negative wallet to offset the other wallet", () => {
    const result = calculateCombinedBuyingPower({ USD: -10, MYR: 100 }, 4, "MYR");
    expect(result?.available).toBe(60);
  });

  it("withholds combined buying power when FX is unavailable or invalid", () => {
    expect(calculateCombinedBuyingPower({ USD: 100, MYR: 100 }, null, "MYR")).toBeNull();
    expect(calculateCombinedBuyingPower({ USD: 100, MYR: 100 }, 0, "USD")).toBeNull();
  });
});

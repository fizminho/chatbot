import { describe, expect, it } from "vitest";
import { planLosersBasket, type LosersBasketCandidate } from "../src/calc/losers/basket";

const candidate = (ticker: string, overrides: Partial<LosersBasketCandidate> = {}): LosersBasketCandidate => ({
  ticker, verdict: "candidate_stabilising", researchScore: 90, currency: "USD", price: 10, stopLoss: 9,
  lotSize: 1, cluster: ticker, confidenceFactor: 1, existingValueMyr: 0, ...overrides,
});
const base = (candidates: LosersBasketCandidate[]) => ({
  candidates, totalBudget: 10000, budgetCurrency: "MYR" as const,
  cashByCurrency: { USD: 1000, MYR: 10000 }, combinedNavMyr: 100000,
  usdMyrRate: 4.4, fxAsOf: "2026-12-04", currentStopExposureMyr: 0,
  now: new Date("2026-12-04T12:00:00.000Z"),
});

describe("Daily Losers basket planner", () => {
  it("allocates only stabilised candidates and respects lot rounding", () => {
    const result = planLosersBasket(base([
      candidate("A", {currency:"MYR",price:2,stopLoss:1.8,lotSize:100}),
      candidate("B", {verdict:"watch_only"}),
    ]));
    expect(result.status).toBe("ready");
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0].quantity % 100).toBe(0);
    expect(result.excluded[0].ticker).toBe("B");
  });
  it("selects at most one name per correlation/sector cluster", () => {
    const result = planLosersBasket(base([
      candidate("A",{cluster:"technology",researchScore:100}),
      candidate("B",{cluster:"technology",researchScore:90}),
      candidate("C",{cluster:"banking",researchScore:80}),
    ]));
    expect(result.allocations.map(row=>row.ticker)).toEqual(["A","C"]);
    expect(result.excluded.find(row=>row.ticker==="B")?.reasons.join(" ")).toMatch(/cluster/);
  });
  it("enforces the per-name combined weight cap", () => {
    const result = planLosersBasket(base([candidate("A",{currency:"MYR",price:10,stopLoss:9,existingValueMyr:24900})]));
    expect(result.allocations).toHaveLength(0);
    expect(result.excluded[0].reasons.join(" ")).toMatch(/weight/);
  });
  it("enforces cumulative cash and budget across the basket", () => {
    const result = planLosersBasket({...base([
      candidate("A",{currency:"USD",price:10,stopLoss:9,lotSize:100,researchScore:100}),
      candidate("B",{currency:"USD",price:10,stopLoss:9,lotSize:100,researchScore:90}),
    ]),cashByCurrency:{USD:1000,MYR:0},totalBudget:500,budgetCurrency:"USD"});
    expect(result.allocations.length).toBeLessThanOrEqual(1);
    expect(result.cashAfter.USD).toBeGreaterThanOrEqual(0);
    expect(result.budgetRemainingMyr).toBeGreaterThanOrEqual(0);
  });
  it("withholds the combined basket when FX is missing or stale", () => {
    expect(planLosersBasket({...base([candidate("A")]),usdMyrRate:null}).status).toBe("insufficient_data");
    expect(planLosersBasket({...base([candidate("A")]),fxAsOf:"2026-11-20"}).status).toBe("insufficient_data");
  });
  it("enforces the aggregate stop-exposure cap", () => {
    const result = planLosersBasket({...base([candidate("A",{currency:"MYR",price:10,stopLoss:9})]),currentStopExposureMyr:5000});
    expect(result.allocations).toHaveLength(0);
    expect(result.excluded[0].reasons.join(" ")).toMatch(/aggregate stop-exposure/);
  });
  it("caps the number of names and does not exceed risk per idea", () => {
    const result = planLosersBasket({...base([
      candidate("A",{researchScore:100}),candidate("B",{researchScore:90}),candidate("C",{researchScore:80}),candidate("D",{researchScore:70}),
    ]),maxNames:2});
    expect(result.namesSelected).toBeLessThanOrEqual(2);
    for (const allocation of result.allocations) expect(allocation.stopRiskMyr).toBeLessThanOrEqual(500+1e-8);
  });
});

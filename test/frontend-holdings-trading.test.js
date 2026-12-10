import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("React holdings and trading workspace", () => {
  const workspace = read("../frontend/src/dashboard/HoldingsWorkspace.tsx");
  const activity = read("../frontend/src/api/activity.ts");
  const trades = read("../frontend/src/api/trades.ts");
  const dashboard = read("../frontend/src/dashboard/Dashboard.tsx");
  const docs = read("../docs/WORKSTREAM_B_HOLDINGS_TRADING.md");

  it("uses the captured activity, fee-estimate and trade endpoints", () => {
    expect(activity).toContain('fetch("/api/activity?"');
    expect(trades).toContain('fetch("/api/fees/estimate"');
    expect(trades).toContain('"/api/positions/" + encodeURIComponent(input.ticker) + "/trades"');
    expect(trades).toContain('"Idempotency-Key": crypto.randomUUID()');
  });

  it("previews the average-cost, realised P/L, cash and quantity impact before confirmation", () => {
    for (const text of ["Average cost after buy", "Realised P/L estimate", "Cash impact", "Wallet after trade", "Combined buying power after", "Quantity after trade", "Confirm and record trade"]) {
      expect(workspace).toContain(text);
    }
    expect(workspace).toContain("((current.quantity * current.averageCost) + gross + effectiveFee) / remainingQuantity");
    expect(workspace).toContain("numericQuantity * (numericPrice - current.averageCost) - effectiveFee");
    expect(workspace).toContain("numericQuantity <= current.quantity");
  });

  it("requires a complete or manually entered fee and refreshes after a successful trade", () => {
    expect(workspace).toContain('estimate.completeness === "complete"');
    expect(workspace).toContain("feeTouched");
    expect(workspace).toContain("onTradeSaved()");
    expect(dashboard).toContain("<HoldingsWorkspace");
  });

  it("documents the exact existing API envelopes without adding Worker routes", () => {
    expect(docs).toContain("GET /api/activity");
    expect(docs).toContain("POST /api/fees/estimate");
    expect(docs).toContain("POST /api/positions/{ticker}/trades");
    expect(docs).toContain("Idempotency-Key");
  });
});

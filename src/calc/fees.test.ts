import { describe, expect, it } from "vitest";
import { estimateMoomooMySellFees } from "./fees";

describe("Moomoo MY fee estimates", () => {
  it("uses the Moomoo MY standard US order schedule for NVDA", () => {
    const result = estimateMoomooMySellFees({ market: "US", instrument: "equity", quantity: 1, price: 100, usdMyr: 4.4 });
    expect(result.currency).toBe("USD");
    expect(result.completeness).toBe("complete");
    expect(result.lines.find(line => line.code === "platform")?.amount).toBe(0.99);
    expect(result.lines.find(line => line.code === "commission")?.amount).toBe(0.03);
    expect(result.netProceeds).not.toBeNull();
  });

  it("uses fractional pricing below one SPUS share", () => {
    const result = estimateMoomooMySellFees({ market: "US", instrument: "etf", quantity: 0.5, price: 100, usdMyr: 4.4 });
    expect(result.lines.find(line => line.code === "commission")).toBeUndefined();
    expect(result.lines.find(line => line.code === "settlement")).toBeUndefined();
    expect(result.lines.find(line => line.code === "platform")?.amount).toBe(0.5);
  });

  it("withholds US net proceeds when Malaysian stamp duty cannot be converted", () => {
    const result = estimateMoomooMySellFees({ market: "US", instrument: "equity", quantity: 2, price: 100 });
    expect(result.completeness).toBe("partial");
    expect(result.netProceeds).toBeNull();
  });

  it("applies Bursa stock commission, platform, clearing and stamp duty", () => {
    const result = estimateMoomooMySellFees({ market: "MY", instrument: "equity", quantity: 1000, price: 1 });
    expect(result.lines.find(line => line.code === "commission")?.amount).toBe(0.3);
    expect(result.lines.find(line => line.code === "platform")?.amount).toBe(3);
    expect(result.lines.find(line => line.code === "clearing")?.amount).toBe(0.3);
    expect(result.lines.find(line => line.code === "stamp_duty")?.amount).toBe(1);
  });

  it("exempts Bursa-listed ETFs from stamp duty through the published exemption period", () => {
    const result = estimateMoomooMySellFees({ market: "MY", instrument: "etf", quantity: 1000, price: 1 });
    expect(result.lines.find(line => line.code === "stamp_duty")).toBeUndefined();
  });
  it("estimates US buy fees without sell-only SEC and TAF charges", async () => {
    const { estimateMoomooMyBuyFees } = await import("./fees");
    const result = estimateMoomooMyBuyFees({ market: "US", instrument: "equity", quantity: 2, price: 100, usdMyr: 4.4 });
    expect(result.completeness).toBe("complete");
    expect(result.lines.find(line => line.code === "platform")?.amount).toBe(0.99);
    expect(result.lines.find(line => line.code === "sec")).toBeUndefined();
    expect(result.lines.find(line => line.code === "taf")).toBeUndefined();
    expect(result.lines.find(line => line.code === "stamp_duty")).toBeDefined();
  });

  it("marks US buy fee estimates partial when stamp duty FX is unavailable", async () => {
    const { estimateMoomooMyBuyFees } = await import("./fees");
    const result = estimateMoomooMyBuyFees({ market: "US", instrument: "equity", quantity: 2, price: 100 });
    expect(result.completeness).toBe("partial");
    expect(result.netProceeds).toBeNull();
  });

  it("estimates Bursa buy fees using the MYR fee schedule", async () => {
    const { estimateMoomooMyBuyFees } = await import("./fees");
    const result = estimateMoomooMyBuyFees({ market: "MY", instrument: "equity", quantity: 1000, price: 1 });
    expect(result.totalKnownFees).toBe(4.6);
  });

});
import { describe, expect, it } from "vitest";
import {
  defaultInstrumentConfig,
  fromInstrumentConfigRow,
  mergeInstrumentConfig,
  validateInstrumentConfigUpdate,
} from "../src/calc/instrument-config";

describe("instrument configuration", () => {
  it("uses generic market defaults without ticker-specific exceptions", () => {
    expect(defaultInstrumentConfig({ ticker: "NVDA", assetType: "equity", currency: "USD" })).toMatchObject({
      ticker: "NVDA", sellable: true, lotSize: 1, fractional: false, strategy: "unknown",
    });
    expect(defaultInstrumentConfig({ ticker: "0480", assetType: "equity", currency: "MYR" })).toMatchObject({
      ticker: "0480", sellable: true, lotSize: 100, fractional: false,
    });
    expect(defaultInstrumentConfig({ ticker: "CASH", assetType: "mmf", currency: "MYR" }).lotSize).toBeNull();
  });

  it("maps persisted boolean flags and nullable broker fields", () => {
    expect(fromInstrumentConfigRow({
      ticker: "SPUS", asset_type: "etf", sellable: 1, lot_size: 0.0001, fractional: 1,
      min_order_value: 0.01, strategy: "unknown", sector: null, benchmark: "SPY",
      next_event_date: null, notes: null, updated_at: "2026-12-04T00:00:00.000Z",
    })).toMatchObject({ ticker: "SPUS", sellable: true, lotSize: 0.0001, fractional: true, minOrderValue: 0.01, benchmark: "SPY" });
  });

  it("merges partial updates without resetting unspecified fields", () => {
    const base = defaultInstrumentConfig({ ticker: "NVDA", assetType: "equity", currency: "USD" });
    expect(mergeInstrumentConfig(base, { strategy: "trend", benchmark: "SPY" })).toMatchObject({
      ticker: "NVDA", lotSize: 1, sellable: true, strategy: "trend", benchmark: "SPY",
    });
  });

  it("validates dates, lot sizes, strategies and bounded text", () => {
    expect(validateInstrumentConfigUpdate({ nextEventDate: "2026-12-04", lotSize: 1, strategy: "income" })).toBeNull();
    expect(validateInstrumentConfigUpdate({ nextEventDate: "04-12-2026" })).toContain("YYYY-MM-DD");
    expect(validateInstrumentConfigUpdate({ lotSize: 0 })).toContain("greater than zero");
    expect(validateInstrumentConfigUpdate({ strategy: "speculate" as never })).toContain("Strategy");
    expect(validateInstrumentConfigUpdate({ notes: "x".repeat(161) })).toContain("160 characters");
  });
});

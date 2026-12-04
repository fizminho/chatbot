export type TickCurrency = "USD" | "MYR";
export type TickMarket = "BURSA" | "US_NMS" | "US_OTC" | "UNKNOWN";
export type TickSecurityType = "equity" | "equity_etf" | "bond_etf" | "etbs" | "commodity_etf";
export type TickRounding = "down" | "up" | "nearest";

export interface TickSizeInput {
  currency: TickCurrency;
  price: number;
  assetType?: "equity" | "etf" | "mmf";
  /** Optional explicit Bursa subtype for instruments outside the generic equity/equity-ETF classes. */
  securityType?: TickSecurityType;
  exchange?: "BURSA" | "US_NMS" | "US_OTC" | "UNKNOWN";
}

export interface TickSizeResult {
  tickSize: number | null;
  market: TickMarket;
  source: "bursa_trading_manual" | "sec_rule_612" | "unavailable";
  note: string;
}

export function getTickSize(input: TickSizeInput): TickSizeResult {
  if (!Number.isFinite(input.price) || input.price <= 0 || input.assetType === "mmf") {
    return { tickSize: null, market: input.currency === "MYR" ? "BURSA" : input.exchange ?? "US_NMS", source: "unavailable", note: "A positive market price and a sellable instrument are required." };
  }
  if (input.currency === "USD" && input.exchange === "UNKNOWN") {
    return { tickSize: null, market: "UNKNOWN", source: "unavailable", note: "Yahoo exchange identity is unavailable; no US or Bursa tick schedule is assumed." };
  }
  if (input.currency === "USD" && input.exchange === "US_OTC") {
    return { tickSize: null, market: "US_OTC", source: "unavailable", note: "SEC Rule 612 applies to NMS stocks, not OTC securities; an instrument-specific OTC increment is required." };
  }
  if (input.currency === "USD" && input.exchange !== "BURSA") {
    const tickSize = input.price < 1 ? 0.0001 : 0.01;
    return {
      tickSize, market: "US_NMS", source: "sec_rule_612",
      note: input.price < 1
        ? "SEC Rule 612 NMS-stock minimum increment below USD 1.00 is USD 0.0001; an exchange or broker may require a coarser increment."
        : "SEC Rule 612 NMS-stock minimum increment is USD 0.01 at or above USD 1.00. Some NMS stocks at or above USD 1.00 may have an assigned USD 0.005 increment under amended Rule 612. This general fallback uses USD 0.01 conservatively; it does not identify the security-specific assigned tier or broker venue increment.",
    };
  }
  const minorUnit = input.currency === "MYR" ? "sen" : "cent";
  const securityType = input.securityType ?? (input.assetType === "etf" ? "equity_etf" : "equity");
  if (securityType === "bond_etf") {
    return { tickSize: 0.001, market: "BURSA", source: "bursa_trading_manual", note: "Bursa bond-based ETF tick size is 0.1 "+minorUnit+" at any price." };
  }
  if (securityType === "etbs") {
    return { tickSize: 0.01, market: "BURSA", source: "bursa_trading_manual", note: "Bursa ETBS tick size is 1 "+minorUnit+" at any price." };
  }
  if (securityType === "equity_etf" || securityType === "commodity_etf") {
    const tickSize = input.price < 1 ? 0.001 : input.price < 3 ? 0.005 : 0.01;
    return { tickSize, market: "BURSA", source: "bursa_trading_manual", note: "Bursa equity/commodity ETF tick schedule: 0.1 "+minorUnit+" below 1.00, 0.5 "+minorUnit+" from 1.00 to 2.995, and 1 "+minorUnit+" from 3.00." };
  }
  const tickSize = input.price < 1 ? 0.005 : input.price < 10 ? 0.01 : input.price < 100 ? 0.02 : 0.1;
  return { tickSize, market: "BURSA", source: "bursa_trading_manual", note: "Bursa general tick schedule: 0.5 "+minorUnit+" below 1.00, 1 "+minorUnit+" from 1.00, 2 "+minorUnit+" from 10.00, and 10 "+minorUnit+" from 100.00." };
}

function decimalsForTick(tick: number): number {
  const text = tick.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
  const point = text.indexOf(".");
  return point < 0 ? 0 : text.length - point - 1;
}

export function roundToTick(value: number, tickSize: number, direction: TickRounding): number {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(tickSize) || tickSize <= 0) {
    throw new Error("Tick rounding requires a positive price and tick size.");
  }
  const units = value / tickSize;
  const roundedUnits = direction === "down" ? Math.floor(units + 1e-10)
    : direction === "up" ? Math.ceil(units - 1e-10) : Math.round(units);
  return Number((roundedUnits * tickSize).toFixed(decimalsForTick(tickSize)));
}

export function roundDownToTick(value: number, tickSize: number): number {
  return roundToTick(value, tickSize, "down");
}
export function roundUpToTick(value: number, tickSize: number): number {
  return roundToTick(value, tickSize, "up");
}
export function isValidTickPrice(value: number, tickSize: number): boolean {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(tickSize) || tickSize <= 0) return false;
  return Math.abs(value / tickSize - Math.round(value / tickSize)) <= 1e-8;
}

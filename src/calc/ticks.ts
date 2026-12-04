/**
 * Exchange price increments used only to round educational price levels.
 * These are not order-routing validations.
 */
export type BursaEtfClass = "equity" | "bond" | "commodity";
export type TickMarket = "BURSA" | "US_NMS" | "US_OTC" | "UNKNOWN";

export interface TickInput {
  currency: "USD" | "MYR";
  price: number;
  assetType: "equity" | "etf";
  bursaEtfClass?: BursaEtfClass | null;
  market?: TickMarket;
}

export function classifyTickMarket(currency: "USD" | "MYR", exchangeName: string | null, fullExchangeName: string | null): TickMarket {
  if (currency === "MYR") return "BURSA";
  const name = (exchangeName ?? "") + " " + (fullExchangeName ?? "");
  if (!name.trim()) return "UNKNOWN";
  if (/(OTC|PINK|GREY|\bPNK\b)/i.test(name)) return "US_OTC";
  if (/(\bKLS\b|KUALA LUMPUR|BURSA)/i.test(name)) return "BURSA";
  return "US_NMS";
}

export interface TickResult {
  size: number | null;
  source: string;
  note: string | null;
}

export function getPriceTick(input: TickInput): TickResult {
  if (!Number.isFinite(input.price) || input.price <= 0) {
    throw new Error("Tick lookup requires a positive finite price.");
  }
  if (input.currency === "USD" && input.market !== "BURSA") {
    const market = input.market ?? "US_NMS";
    if (market === "US_OTC" || market === "UNKNOWN") {
      return {
        size: null,
        source: market === "US_OTC" ? "US OTC tick unavailable" : "US exchange identity unavailable",
        note: market === "US_OTC"
          ? "SEC Rule 612 applies to NMS stocks, not OTC securities; no OTC increment is assumed."
          : "Yahoo exchange identity is missing; no US NMS or Bursa tick schedule is assumed.",
      };
    }
    // SEC Rule 612: $0.01 is the conservative penny grid at >= $1.
    // A subset of NMS stocks may be assigned $0.005; penny rounding remains valid.
    return input.price < 1
      ? { size: 0.0001, source: "SEC Rule 612 NMS baseline", note: "Sub-$1 NMS baseline; venue-specific restrictions may be stricter." }
      : { size: 0.01, source: "SEC Rule 612 conservative penny grid", note: "Some NMS stocks may be assigned a $0.005 increment; $0.01 remains a valid coarser grid." };
  }
  if (input.assetType === "etf") {
    if (input.bursaEtfClass === "bond") {
      return { size: 0.001, source: "Bursa Malaysia Trading Manual, ETF schedule", note: null };
    }
    if (input.bursaEtfClass === "equity" || input.bursaEtfClass === "commodity") {
      const size = input.price < 1 ? 0.001 : input.price < 3 ? 0.005 : 0.01;
      return { size, source: "Bursa Malaysia Trading Manual, equity ETF schedule", note: null };
    }
    return { size: null, source: "unknown Bursa ETF subtype", note: "Bursa ETF tick size depends on ETF subtype; configure the subtype before rounding." };
  }
  const size = input.price < 1 ? 0.005 : input.price < 10 ? 0.01 : input.price <= 99.98 ? 0.02 : input.price >= 100 ? 0.1 : null;
  return { size, source: "Bursa Malaysia Trading Manual, ordinary securities schedule", note: size === null ? "Price is outside a documented Bursa ordinary-equity price band." : null };
}

export function roundDownToTick(value: number, tick: number | null): number {
  if (!Number.isFinite(value)) throw new Error("Price must be finite.");
  if (tick === null) return value;
  return Number((Math.floor((value + tick * 1e-9) / tick) * tick).toFixed(8));
}

export function roundUpToTick(value: number, tick: number | null): number {
  if (!Number.isFinite(value)) throw new Error("Price must be finite.");
  if (tick === null) return value;
  return Number((Math.ceil((value - tick * 1e-9) / tick) * tick).toFixed(8));
}


/** Percentage of the quoted price represented by one valid exchange tick. */
export function getTickToPriceRatioPct(input: TickInput): number | null {
  const tick = getPriceTick(input).size;
  return tick === null ? null : (tick / input.price) * 100;
}

/** Bursa ordinary-equity tick ratio used by the Daily Losers hard gate. */
export function getBursaEquityTickToPriceRatioPct(price: number): number | null {
  return getTickToPriceRatioPct({ currency: "MYR", price, assetType: "equity", market: "BURSA" });
}

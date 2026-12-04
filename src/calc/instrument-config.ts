export type InstrumentAssetType = "equity" | "etf" | "mmf";
export type InstrumentStrategy = "trend" | "pullback" | "value" | "income" | "unknown";

export interface InstrumentConfig {
  ticker: string;
  assetType: InstrumentAssetType;
  sellable: boolean;
  lotSize: number | null;
  fractional: boolean;
  minOrderValue: number | null;
  strategy: InstrumentStrategy;
  sector: string | null;
  benchmark: string | null;
  nextEventDate: string | null;
  notes: string | null;
  updatedAt?: string;
}

export type InstrumentConfigUpdate = Partial<Omit<InstrumentConfig, "ticker" | "updatedAt">>;

export interface InstrumentConfigRow {
  ticker: string;
  asset_type: InstrumentAssetType;
  sellable: number;
  lot_size: number | null;
  fractional: number;
  min_order_value: number | null;
  strategy: InstrumentStrategy;
  sector: string | null;
  benchmark: string | null;
  next_event_date: string | null;
  notes: string | null;
  updated_at: string;
}

export function fromInstrumentConfigRow(row: InstrumentConfigRow): InstrumentConfig {
  return {
    ticker: row.ticker.toUpperCase(),
    assetType: row.asset_type,
    sellable: row.sellable === 1,
    lotSize: row.lot_size,
    fractional: row.fractional === 1,
    minOrderValue: row.min_order_value,
    strategy: row.strategy,
    sector: row.sector,
    benchmark: row.benchmark,
    nextEventDate: row.next_event_date,
    notes: row.notes,
    updatedAt: row.updated_at,
  };
}

export function defaultInstrumentConfig(input: {
  ticker: string;
  assetType: InstrumentAssetType;
  currency: "USD" | "MYR";
}): InstrumentConfig {
  return {
    ticker: input.ticker.toUpperCase(),
    assetType: input.assetType,
    sellable: true,
    lotSize: input.assetType === "mmf" ? null : input.currency === "MYR" ? 100 : 1,
    fractional: false,
    minOrderValue: null,
    strategy: "unknown",
    sector: null,
    benchmark: null,
    nextEventDate: null,
    notes: null,
  };
}

export function mergeInstrumentConfig(
  base: InstrumentConfig,
  update: InstrumentConfigUpdate,
): InstrumentConfig {
  return { ...base, ...update, ticker: base.ticker };
}

export function validateInstrumentConfigUpdate(update: InstrumentConfigUpdate): string | null {
  if (update.assetType !== undefined && !["equity", "etf", "mmf"].includes(update.assetType)) return "Asset type must be equity, etf or mmf.";
  if (update.strategy !== undefined && !["trend", "pullback", "value", "income", "unknown"].includes(update.strategy)) return "Strategy must be trend, pullback, value, income or unknown.";
  if (update.lotSize !== undefined && update.lotSize !== null && (!Number.isFinite(update.lotSize) || update.lotSize <= 0)) return "Lot size must be greater than zero, or '-' to clear it.";
  if (update.minOrderValue !== undefined && update.minOrderValue !== null && (!Number.isFinite(update.minOrderValue) || update.minOrderValue < 0)) return "Minimum order value cannot be negative.";
  if (update.nextEventDate !== undefined && update.nextEventDate !== null && !/^\\d{4}-\\d{2}-\\d{2}$/.test(update.nextEventDate)) return "Next event date must use YYYY-MM-DD, or '-' to clear it.";
  for (const [label, value] of [["Sector", update.sector], ["Benchmark", update.benchmark], ["Notes", update.notes]] as const) {
    if (value !== undefined && value !== null && value.length > 160) return label + " must be 160 characters or fewer.";
  }
  return null;
}

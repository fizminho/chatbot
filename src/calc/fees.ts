/**
 * Versioned Moomoo Malaysia fee estimates.
 *
 * These are estimates for Moomoo Securities Malaysia (not Moomoo Financial Inc.).
 * The profile is intentionally data-driven so rates/effective dates can be
 * updated without changing the calculation engine.
 */
export type FeeMarket = "US" | "MY";
export type FeeInstrument = "equity" | "etf" | "reit" | "warrant";
export type FeeSide = "buy" | "sell";

export interface FeeLine {
  code: string;
  label: string;
  amount: number;
  currency: "USD" | "MYR";
  chargedBy: "broker" | "regulator" | "government" | "clearing";
}
export interface FeeEstimate {
  market: FeeMarket;
  currency: "USD" | "MYR";
  grossAmount: number;
  totalKnownFees: number;
  netProceeds: number | null;
  lines: FeeLine[];
  completeness: "complete" | "partial";
  assumptions: string[];
  profileId: string;
  effectiveFrom: string;
}

export interface MoomooFeeProfile {
  id: string;
  effectiveFrom: string;
  us: {
    commissionRate: number;
    commissionMinimum: number;
    platformPerOrder: number;
    fractionalPlatformRate: number;
    fractionalPlatformCap: number;
    settlementPerShare: number;
    settlementCapRate: number;
    secSellRate: number;
    secSellMinimum: number;
    catNmsPerShare: number;
    catOtcPerShare: number;
    tafPerShare: number;
    stampDutyMyrPerRm1000: number;
    foreignShareStampCapMyr: number;
    foreignEtfStampCapMyr: number;
  };
  my: {
    commissionRate: number;
    commissionMinimum: number;
    platformPerOrder: number;
    clearingRate: number;
    clearingCap: number;
    stampDutyMyrPerRm1000: number;
    stampDutyCap: number;
    sstRate: number;
    sstEnabled: boolean;
  };
}

export const MOOMOO_MY_PROFILE: MoomooFeeProfile = {
  id: "moomoo-my-2026-12",
  effectiveFrom: "2026-12-03",
  us: {
    commissionRate: 0.0003,
    commissionMinimum: 0,
    platformPerOrder: 0.99,
    fractionalPlatformRate: 0.0099,
    fractionalPlatformCap: 0.99,
    settlementPerShare: 0.003,
    settlementCapRate: 0.01,
    secSellRate: 0.0000206,
    secSellMinimum: 0.01,
    catNmsPerShare: 0.000003,
    catOtcPerShare: 0.00000003,
    tafPerShare: 0,
    stampDutyMyrPerRm1000: 1,
    foreignShareStampCapMyr: 1000,
    foreignEtfStampCapMyr: 200,
  },
  my: {
    commissionRate: 0.0003,
    commissionMinimum: 0,
    platformPerOrder: 3,
    clearingRate: 0.0003,
    clearingCap: 1000,
    stampDutyMyrPerRm1000: 1,
    stampDutyCap: 1000,
    // Moomoo MY states SST applies only after its SST registration takes effect.
    // Keep disabled until the account's applicable effective date is confirmed.
    sstRate: 0.08,
    sstEnabled: false,
  },
};

const ceilTo = (value: number, unit: number): number =>
  Math.ceil((value - 1e-12) / unit) * unit;
const roundMoney = (value: number, decimals = 2): number =>
  Math.round((value + Number.EPSILON) * 10 ** decimals) / 10 ** decimals;
const validPositive = (value: number) => Number.isFinite(value) && value > 0;

/**
 * Estimate one sell order. A partial fill is treated as one order, consistent
 * with the broker's commission/platform fee rule. Per-trade regulatory charges
 * are estimated as one trade because fill-level data is not available here.
 *
 * For US trades, usdMyr is MYR per USD and is required to estimate Malaysian
 * stamp duty. If unavailable, the result is explicitly partial and net proceeds
 * are withheld rather than pretending the omitted tax is zero.
 */
function estimateMoomooMyFees(input: {
  side: FeeSide;
  market: FeeMarket;
  instrument: FeeInstrument;
  quantity: number;
  price: number;
  usdMyr?: number | null;
  otc?: boolean;
  profile?: MoomooFeeProfile;
}): FeeEstimate {
  const profile = input.profile ?? MOOMOO_MY_PROFILE;
  if (!validPositive(input.quantity) || !validPositive(input.price)) {
    throw new Error("Fee estimate requires a positive quantity and price.");
  }
  const gross = input.quantity * input.price;
  const lines: FeeLine[] = [];
  const add = (code: string, label: string, amount: number, currency: "USD" | "MYR", chargedBy: FeeLine["chargedBy"]) => {
    if (amount > 0) lines.push({ code, label, amount: roundMoney(amount, currency === "USD" ? 4 : 2), currency, chargedBy });
  };
  const assumptions: string[] = ["One sell order; multiple fills are aggregated where Moomoo's order-level pricing applies."];
  let known = 0;
  let complete = true;

  if (input.market === "US") {
    const f = profile.us;
    const fractionalOnly = input.quantity < 1;
    const commission = fractionalOnly ? 0 : Math.max(f.commissionMinimum, ceilTo(gross * f.commissionRate, 0.01));
    const platform = fractionalOnly
      ? Math.min(f.fractionalPlatformCap, ceilTo(gross * f.fractionalPlatformRate, 0.01))
      : f.platformPerOrder;
    const settlement = fractionalOnly ? 0 : Math.min(input.quantity * f.settlementPerShare, gross * f.settlementCapRate);
    const sec = fractionalOnly || input.side === "buy" ? 0 : Math.max(f.secSellMinimum, gross * f.secSellRate);
    const cat = fractionalOnly ? 0 : input.quantity * (input.otc ? f.catOtcPerShare : f.catNmsPerShare);
    const taf = fractionalOnly || input.side === "buy" ? 0 : input.quantity * f.tafPerShare;
    add("commission", "Commission", commission, "USD", "broker");
    add("platform", "Platform fee", platform, "USD", "broker");
    add("settlement", "Settlement fee", settlement, "USD", "clearing");
    add("sec", "SEC fee (sell)", sec, "USD", "regulator");
    add("taf", "Trading Activity Fee", taf, "USD", "regulator");
    add("cat", "Consolidated Audit Trail fee", cat, "USD", "regulator");
    known = lines.reduce((sum, line) => sum + line.amount, 0);
    if (validPositive(input.usdMyr ?? 0)) {
      const myrValue = gross * input.usdMyr!;
      const stampCap = input.instrument === "equity" ? f.foreignShareStampCapMyr : f.foreignEtfStampCapMyr;
      const stampMyr = Math.min(stampCap, Math.ceil(myrValue / 1000) * f.stampDutyMyrPerRm1000);
      const stampUsd = stampMyr / input.usdMyr!;
      add("stamp_duty", "Malaysian stamp duty (converted from MYR)", stampUsd, "USD", "government");
      known = lines.reduce((sum, line) => sum + line.amount, 0);
    } else {
      complete = false;
      assumptions.push("Malaysian stamp duty is excluded because a valid USD/MYR rate was unavailable; net proceeds are withheld.");
    }
    if (fractionalOnly) assumptions.push("Below one share: commission and US settlement/regulatory fees waived; fractional platform fee applies.");
    if (input.side === "buy") assumptions.push("Buy-side estimate excludes sell-only SEC and Trading Activity Fees.");
    else assumptions.push("One share or more: standard US commission/platform and applicable sell-side regulatory fees apply.");
    assumptions.push("ADR custody charges are excluded because they are issuer-specific and not predictable from this holding alone.");
    return {
      market: "US", currency: "USD", grossAmount: roundMoney(gross, 4),
      totalKnownFees: roundMoney(known, 4), netProceeds: complete ? roundMoney(gross - known, 4) : null,
      lines, completeness: complete ? "complete" : "partial", assumptions,
      profileId: profile.id, effectiveFrom: profile.effectiveFrom,
    };
  }

  const f = profile.my;
  const commission = Math.max(f.commissionMinimum, ceilTo(gross * f.commissionRate, 0.01));
  const platform = f.platformPerOrder;
  const clearing = Math.min(gross * f.clearingRate, f.clearingCap);
  // Bursa-listed ETFs are exempt from stamp duty through 31 Dec 2028.
  const etfExempt = input.instrument === "etf";
  const stamp = etfExempt ? 0 : Math.min(f.stampDutyCap, Math.ceil(gross / 1000) * f.stampDutyMyrPerRm1000);
  add("commission", "Commission", commission, "MYR", "broker");
  add("platform", "Platform fee", platform, "MYR", "broker");
  add("clearing", "Bursa clearing fee", clearing, "MYR", "clearing");
  add("stamp_duty", etfExempt ? "Stamp duty (Bursa ETF exemption)" : "Stamp duty", stamp, "MYR", "government");
  if (etfExempt) assumptions.push("Bursa-listed ETF stamp-duty exemption assumed through 31 December 2028.");
  if (f.sstEnabled) {
    const sst = (commission + platform + clearing) * f.sstRate;
    add("sst", "SST on applicable broker/clearing fees", sst, "MYR", "government");
  } else {
    assumptions.push("SST is not added: Moomoo MY's published schedule makes collection conditional on its SST registration effective date.");
  }
  known = lines.reduce((sum, line) => sum + line.amount, 0);
  return {
    market: "MY", currency: "MYR", grossAmount: roundMoney(gross),
    totalKnownFees: roundMoney(known), netProceeds: roundMoney(gross - known),
    lines, completeness: "complete", assumptions,
    profileId: profile.id, effectiveFrom: profile.effectiveFrom,
  };
}


/** Estimate one buy order using the same versioned Moomoo MY fee profile. */
export function estimateMoomooMyBuyFees(input: {
  market: FeeMarket;
  instrument: FeeInstrument;
  quantity: number;
  price: number;
  usdMyr?: number | null;
  otc?: boolean;
  profile?: MoomooFeeProfile;
}): FeeEstimate {
  return estimateMoomooMyFees({ ...input, side: "buy" });
}

/** Backward-compatible sell estimator. */
export function estimateMoomooMySellFees(input: {
  market: FeeMarket;
  instrument: FeeInstrument;
  quantity: number;
  price: number;
  usdMyr?: number | null;
  otc?: boolean;
  profile?: MoomooFeeProfile;
}): FeeEstimate {
  return estimateMoomooMyFees({ ...input, side: "sell" });
}

import { describe, expect, it } from "vitest";
import {
  aggregateDividendIncomeV2,
  calculateTimeWeightedReturnV2,
  calculateXirrFromSnapshotsV2,
  calculateXirrV2,
  replayFifoTradesV2,
  type AccountingTradeV2,
  type PortfolioSnapshotV2,
} from "../src/calc/accounting-v2";

const trades:AccountingTradeV2[]=[
  {id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:10,ts:"2025-01-01T10:00:00Z",currency:"USD",usdMyrRate:4.5},
  {id:2,ticker:"ABC",side:"sell",qty:4,price:120,fee:4,ts:"2025-02-01T10:00:00Z",currency:"USD",usdMyrRate:4.6},
];

describe("accounting V2 FIFO replay",()=>{
  it("capitalizes buy fees, deducts sell fees and decomposes MYR price and FX effects",()=>{
    const result=replayFifoTradesV2({
      ticker:"ABC",currency:"USD",asOfDate:"2025-03-01",currentQuantity:6,currentPrice:130,currentFxRate:4.7,
      trades,splits:[],
    });
    expect(result.historyComplete).toBe(true);
    expect(result.realizedPnlNative).toBe(72);
    expect(result.unrealizedPnlNative).toBe(174);
    expect(result.totalReturnPnlNative).toBe(246);
    expect(result.realizedPriceEffectMyr).toBe(342);
    expect(result.realizedFxEffectMyr).toBe(48);
    expect(result.realizedSellFeesMyr).toBe(18.4);
    expect(result.unrealizedPriceEffectMyr).toBe(783);
    expect(result.unrealizedFxEffectMyr).toBe(156);
    expect(result.fxEffectAvailable).toBe(true);
    expect(result.openLots).toHaveLength(1);
    expect(result.openLots[0].quantity).toBe(6);
  });

  it("uses FIFO lots for partial sells and preserves the remaining lot cost",()=>{
    const result=replayFifoTradesV2({
      ticker:"ABC",currency:"MYR",asOfDate:"2025-03-01",currentQuantity:8,currentPrice:125,
      trades:[
        {id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:10,ts:"2025-01-01"},
        {id:2,ticker:"ABC",side:"buy",qty:10,price:120,fee:20,ts:"2025-01-15"},
        {id:3,ticker:"ABC",side:"sell",qty:12,price:130,fee:12,ts:"2025-02-01"},
      ],
    });
    expect(result.historyComplete).toBe(true);
    expect(result.realizedPnlNative).toBe(294);
    expect(result.unrealizedPnlNative).toBe(24);
    expect(result.openLots).toHaveLength(1);
    expect(result.openLots[0].costPrice).toBe(122);
  });

  it("adjusts pre-split trade quantities and prices into current share units",()=>{
    const result=replayFifoTradesV2({
      ticker:"ABC",currency:"MYR",asOfDate:"2025-04-01",currentQuantity:15,currentPrice:65,
      trades:[
        {id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:0,ts:"2025-01-01"},
        {id:2,ticker:"ABC",side:"sell",qty:5,price:60,fee:0,ts:"2025-03-01"},
      ],
      splits:[{date:"2025-02-01",ratio:2}],
    });
    expect(result.historyComplete).toBe(true);
    expect(result.splitAdjustedTradeCount).toBe(1);
    expect(result.realizedPnlNative).toBe(50);
    expect(result.quantityReplayed).toBe(15);
  });

  it("does not apply future splits and withholds results when replay quantity mismatches",()=>{
    const result=replayFifoTradesV2({
      ticker:"ABC",currency:"MYR",asOfDate:"2025-01-15",currentQuantity:10,currentPrice:100,
      trades:[{id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:0,ts:"2025-01-01"}],
      splits:[{date:"2025-02-01",ratio:2}],
    });
    expect(result.historyComplete).toBe(true);
    expect(result.splitAdjustedTradeCount).toBe(0);
    const mismatch=replayFifoTradesV2({
      ticker:"ABC",currency:"MYR",asOfDate:"2025-01-15",currentQuantity:20,currentPrice:100,
      trades:[{id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:0,ts:"2025-01-01"}],
    });
    expect(mismatch.historyComplete).toBe(false);
    expect(mismatch.realizedPnlNative).toBeNull();
    expect(mismatch.totalReturnPnlNative).toBeNull();
  });

  it("retains matched FIFO realised P/L when current quantity does not reconcile",()=>{
    const result=replayFifoTradesV2({
      ticker:"abc",currency:"MYR",asOfDate:"2025-03-01",currentQuantity:20,currentPrice:130,
      trades:[
        {id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:10,ts:"2025-01-01"},
        {id:2,ticker:"ABC",side:"sell",qty:4,price:120,fee:4,ts:"2025-02-01"},
      ],
    });
    expect(result.historyComplete).toBe(false);
    expect(result.matchedSellQuantity).toBe(4);
    expect(result.realizedPnlNative).toBe(72);
    expect(result.unrealizedPnlNative).toBeNull();
    expect(result.notes).toContain("Replayed FIFO quantity does not match the current holding quantity.");
  });

  it("keeps native PnL but withholds FX decomposition when a USD trade rate is missing",()=>{
    const result=replayFifoTradesV2({
      ticker:"ABC",currency:"USD",asOfDate:"2025-03-01",currentQuantity:6,currentPrice:130,currentFxRate:4.7,
      trades:[
        {id:1,ticker:"ABC",side:"buy",qty:10,price:100,fee:10,ts:"2025-01-01"},
        {id:2,ticker:"ABC",side:"sell",qty:4,price:120,fee:4,ts:"2025-02-01",usdMyrRate:4.6},
      ],
    });
    expect(result.historyComplete).toBe(true);
    expect(result.realizedPnlNative).toBe(72);
    expect(result.fxEffectAvailable).toBe(false);
    expect(result.realizedPriceEffectMyr).toBeNull();
    expect(result.unrealizedFxEffectMyr).toBeNull();
  });
});

describe("accounting V2 performance",()=>{
  it("chain-links time-weighted returns after external deposits",()=>{
    const snapshots:PortfolioSnapshotV2[]=[
      {snapshotDate:"2025-01-01",totalValue:1000,netExternalFlow:0,completeness:"complete"},
      {snapshotDate:"2025-01-02",totalValue:1100,netExternalFlow:100,completeness:"complete"},
      {snapshotDate:"2025-01-03",totalValue:1155,netExternalFlow:0,completeness:"complete"},
    ];
    const result=calculateTimeWeightedReturnV2(snapshots);
    expect(result.status).toBe("ready");
    expect(result.totalReturnPct).toBeCloseTo(5,8);
    expect(result.annualizedReturnPct).toBeNull();
  });

  it("withholds TWR for incomplete or missing snapshots",()=>{
    const snapshots:PortfolioSnapshotV2[]=[
      {snapshotDate:"2025-01-01",totalValue:1000,netExternalFlow:0,completeness:"complete"},
      {snapshotDate:"2025-01-20",totalValue:1100,netExternalFlow:0,completeness:"manual_data"},
    ];
    expect(calculateTimeWeightedReturnV2(snapshots).status).toBe("incomplete_data");
    expect(calculateTimeWeightedReturnV2([
      snapshots[0],{...snapshots[1],snapshotDate:"2025-01-20",completeness:"complete"},
    ]).status).toBe("incomplete_data");
  });

  it("calculates XIRR from dated investor cash flows and rejects invalid flows",()=>{
    const result=calculateXirrV2([
      {date:"2025-01-01",amount:-1000},
      {date:"2026-01-01",amount:1100},
    ]);
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(0.09);
    expect(result!).toBeLessThan(0.11);
    expect(calculateXirrV2([{date:"2025-01-01",amount:-1000},{date:"2026-01-01",amount:-1100}])).toBeNull();
    expect(calculateXirrV2([{date:"invalid",amount:-1000},{date:"2026-01-01",amount:1100}])).toBeNull();
  });

  it("uses cash ledger deposits and withdrawals for XIRR, not dividends or trades",()=>{
    const snapshots:PortfolioSnapshotV2[]=[
      {snapshotDate:"2025-01-01",totalValue:1000,netExternalFlow:0,completeness:"complete"},
      {snapshotDate:"2026-01-01",totalValue:1150,netExternalFlow:0,completeness:"complete"},
    ];
    const result=calculateXirrFromSnapshotsV2(snapshots,[{date:"2025-06-01",amount:100}]);
    expect(result.status).toBe("ready");
    expect(result.annualizedReturnPct).not.toBeNull();
  });

  it("withholds XIRR when the latest valuation snapshot is incomplete",()=>{
    const snapshots:PortfolioSnapshotV2[]=[
      {snapshotDate:"2025-01-01",totalValue:1000,netExternalFlow:0,completeness:"complete"},
      {snapshotDate:"2025-12-30",totalValue:1200,netExternalFlow:0,completeness:"complete"},
      {snapshotDate:"2025-12-31",totalValue:null,netExternalFlow:0,completeness:"incomplete"},
    ];
    const result=calculateXirrFromSnapshotsV2(snapshots,[{date:"2025-06-01",amount:100}]);
    expect(result.status).toBe("incomplete_data");
    expect(result.annualizedReturnPct).toBeNull();
    expect(result.endDate).toBe("2025-12-31");
  });

  it("aggregates dividend income by ticker and currency, excluding future payments",()=>{
    const result=aggregateDividendIncomeV2([
      {ticker:"AAA",currency:"USD",grossAmount:10,taxAmount:1,netAmount:9,payDate:"2025-02-01"},
      {ticker:"AAA",currency:"USD",grossAmount:5,taxAmount:0.5,netAmount:4.5,payDate:"2025-03-01"},
      {ticker:"BBB",currency:"MYR",grossAmount:20,taxAmount:0,netAmount:20,payDate:"2025-12-31"},
    ],"2025-06-01");
    expect(result.byTicker).toHaveLength(1);
    expect(result.byTicker[0].netAmount).toBe(13.5);
    expect(result.byCurrency[0].currency).toBe("USD");
  });
});

import {describe,it,expect} from "vitest";
import {calculateExitPlan,defaultExitPolicy} from "../../src/calc/exit-plan";
describe("exit quantity planning",()=>{
 it("applies safe automatic defaults to whole-share equities",()=>{expect(defaultExitPolicy({ticker:"0480",assetType:"equity",currency:"MYR",quantity:2900})).toEqual({tp1Fraction:.3,lotSize:100});expect(defaultExitPolicy({ticker:"AAPL",assetType:"equity",currency:"USD",quantity:7})).toEqual({tp1Fraction:.3,lotSize:1,minimumTp1Quantity:1});});
 it("withholds defaults for fractional holdings, ETFs and MMFs",()=>{expect(defaultExitPolicy({ticker:"SPUS",assetType:"etf",currency:"USD",quantity:15.0997})).toBeNull();expect(defaultExitPolicy({ticker:"ETF",assetType:"etf",currency:"USD",quantity:15})).toBeNull();expect(defaultExitPolicy({ticker:"18003765.FD",assetType:"mmf",currency:"MYR",quantity:2507.8502})).toBeNull();});
 it("uses a minimum one-share TP1 when the position can retain at least one share",()=>{const policy=defaultExitPolicy({ticker:"NVDA",assetType:"equity",currency:"USD",quantity:3})!;const p=calculateExitPlan({quantity:3,policy,policySource:"default",tp1Price:200,tp2Price:220,stopPrice:150});expect(p.tp1Quantity).toBe(1);expect(p.tp1Remaining).toBe(2);expect(p.tp2QuantityAfterTp1).toBe(2);expect(p.slQuantity).toBe(3);expect(p.policySource).toBe("default");expect(p.notes.join(" ")).toContain("minimum partial quantity");});
 it("splits TP1 and TP2 using configured fraction and lot size",()=>{
  const p=calculateExitPlan({quantity:1000,policy:{tp1Fraction:.3,lotSize:100},tp1Price:12,tp2Price:14,stopPrice:9});
  expect(p.tp1Quantity).toBe(300);expect(p.tp1Remaining).toBe(700);expect(p.tp2QuantityAfterTp1).toBe(700);expect(p.slQuantity).toBe(1000);
  expect(p.tp1EstimatedProceeds).toBe(3600);expect(p.tp2EstimatedProceedsAfterTp1).toBe(9800);expect(p.slEstimatedProceeds).toBe(9000);
 });
 it("uses the full current quantity for TP2 after TP1 is marked filled",()=>{const p=calculateExitPlan({quantity:700,policy:{tp1Fraction:.3,lotSize:100,tp1Filled:true},tp1Price:12,tp2Price:14,stopPrice:9});expect(p.tp1AlreadyFilled).toBe(true);expect(p.tp1Quantity).toBe(0);expect(p.tp1Remaining).toBe(700);expect(p.tp2QuantityAfterTp1).toBe(700);expect(p.notes.join(" ")).toContain("manually marked as filled")});
 it("rounds TP1 down and leaves the exact remainder for TP2",()=>{
  const p=calculateExitPlan({quantity:155,policy:{tp1Fraction:.3,lotSize:10},tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.tp1Quantity).toBe(40);expect(p.tp1Remaining).toBe(115);
 });
 it("does not invent quantities when policy is missing",()=>{
  const p=calculateExitPlan({quantity:100,policy:null,tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.configured).toBe(false);expect(p.tp1Quantity).toBeNull();expect(p.slQuantity).toBeNull();
 });
 it("flags TP1 quantity below one configured lot",()=>{
  const p=calculateExitPlan({quantity:20,policy:{tp1Fraction:.1,lotSize:100},tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.tp1Quantity).toBe(0);expect(p.notes.length).toBeGreaterThan(0);
 });
 it("automatically signals a partial TP1 exit only on a fresh dated close",()=>{const policy=defaultExitPolicy({ticker:"AAPL",assetType:"equity",currency:"USD",quantity:10})!;const p=calculateExitPlan({quantity:10,policy,currentPrice:205,priceIsFresh:true,sellable:true,tp1Price:200,tp2Price:220,stopPrice:150});expect(p.decision).toMatchObject({status:"sell_tp1_partial",quantity:3,triggerPrice:200});});
 it("prioritises stop loss and sells the full current position",()=>{const p=calculateExitPlan({quantity:700,policy:{tp1Fraction:.3,lotSize:100,tp1Filled:true},currentPrice:8,priceIsFresh:true,sellable:true,tp1Price:12,tp2Price:14,stopPrice:9});expect(p.decision).toMatchObject({status:"sell_all_stop",quantity:700,triggerPrice:9});});
 it("uses the full current holding when TP2 is reached before TP1",()=>{const p=calculateExitPlan({quantity:1000,policy:{tp1Fraction:.3,lotSize:100},currentPrice:14,priceIsFresh:true,sellable:true,tp1Price:12,tp2Price:14,stopPrice:9});expect(p.decision).toMatchObject({status:"sell_tp2_remaining",quantity:1000,triggerPrice:14});});
 it("withholds exit triggers on stale prices or non-sellable holdings",()=>{const base={quantity:1000,policy:{tp1Fraction:.3,lotSize:100},currentPrice:12.5,tp1Price:12,tp2Price:14,stopPrice:9};expect(calculateExitPlan({...base,priceIsFresh:false,sellable:true}).decision.status).toBe("unavailable");expect(calculateExitPlan({...base,priceIsFresh:true,sellable:false}).decision.status).toBe("unavailable");});
 it("holds after TP1 is already filled until TP2 or stop triggers",()=>{const p=calculateExitPlan({quantity:700,policy:{tp1Fraction:.3,lotSize:100,tp1Filled:true},currentPrice:12.5,priceIsFresh:true,sellable:true,tp1Price:12,tp2Price:14,stopPrice:9});expect(p.decision).toMatchObject({status:"hold",quantity:0});});
 it("keeps TP2 remainder conditional on TP1 filling",()=>{
  const p=calculateExitPlan({quantity:100,policy:{tp1Fraction:.4,lotSize:1},tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.tp2QuantityAfterTp1).toBe(60);expect(p.notes.join(" ")).toContain("If price reaches TP2 before TP1");
 });
});

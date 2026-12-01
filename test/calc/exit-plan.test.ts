import {describe,it,expect} from "vitest";
import {calculateExitPlan} from "../../src/calc/exit-plan";
describe("exit quantity planning",()=>{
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
 it("keeps TP2 remainder conditional on TP1 filling",()=>{
  const p=calculateExitPlan({quantity:100,policy:{tp1Fraction:.4,lotSize:1},tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.tp2QuantityAfterTp1).toBe(60);expect(p.notes.join(" ")).toContain("If price reaches TP2 before TP1");
 });
});

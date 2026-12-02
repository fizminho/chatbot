import {describe,it,expect} from "vitest";
import {calculateExitPlan,calculateAutomaticExitPolicy} from "../../src/calc/exit-plan";
const standard=(ticker:string,currency:"USD"|"MYR",quantity:number)=>calculateAutomaticExitPolicy({
 ticker,assetType:"equity",currency,quantity,volatilityClass:"low",confidence:"standard",maturityStage:"mature",riskReward1:1.5,riskReward2:2.5,
});
describe("automatic exit quantity planning",()=>{
 it("keeps more shares for TP2 when technical evidence is mature and strong",()=>{
  expect(standard("AAPL","USD",100)).toMatchObject({tp1Fraction:.3,lotSize:1});
 });
 it("automatically realises more at TP1 when confidence, maturity, volatility and reward-risk weaken",()=>{
  const policy=calculateAutomaticExitPolicy({ticker:"0480",assetType:"equity",currency:"MYR",quantity:2900,volatilityClass:"high",confidence:"low",maturityStage:"developing",riskReward1:.8,riskReward2:1.6});
  expect(policy).toMatchObject({tp1Fraction:.65,lotSize:100});
  const plan=calculateExitPlan({quantity:2900,policy,tp1Price:.502,tp2Price:.58,stopPrice:.324});
  expect(plan.tp1Quantity).toBe(1800);
  expect(plan.tp1Remaining).toBe(1100);
 });
 it("enables Moomoo fractional exit sizing for SPUS only",()=>{
  const policy=calculateAutomaticExitPolicy({ticker:"SPUS",assetType:"etf",currency:"USD",quantity:15.0997,volatilityClass:"normal",confidence:"standard",maturityStage:"mature",riskReward1:1.5,riskReward2:2.5});
  expect(policy).toMatchObject({lotSize:0.0001,minimumTp1OrderValue:0.01});
  const plan=calculateExitPlan({quantity:15.0997,policy,policySource:"automatic",tp1Price:45,tp2Price:50,stopPrice:38,currentPrice:46,priceIsFresh:true,sellable:true});
  expect(plan.configured).toBe(true);
  expect(plan.tp1Quantity).toBe(5.2848);
  expect(plan.tp1Remaining).toBe(9.8149);
  expect(plan.decision).toMatchObject({status:"sell_tp1_partial",quantity:5.2848});
  expect(calculateAutomaticExitPolicy({ticker:"SPY",assetType:"etf",currency:"USD",quantity:15,volatilityClass:"normal",confidence:"standard",maturityStage:"mature",riskReward1:1.5,riskReward2:2.5})).toBeNull();
  expect(calculateAutomaticExitPolicy({ticker:"AAPL",assetType:"equity",currency:"USD",quantity:3.5,volatilityClass:"low",confidence:"standard",maturityStage:"mature",riskReward1:1.5,riskReward2:2.5})).toBeNull();
  expect(calculateAutomaticExitPolicy({ticker:"18003765.FD",assetType:"mmf",currency:"MYR",quantity:2500,volatilityClass:"low",confidence:"standard",maturityStage:"mature",riskReward1:null,riskReward2:null})).toBeNull();
 });
 it("skips a SPUS fractional TP1 sell below Moomoo MY minimum notional",()=>{
  const policy=calculateAutomaticExitPolicy({ticker:"SPUS",assetType:"etf",currency:"USD",quantity:0.0004,volatilityClass:"low",confidence:"standard",maturityStage:"mature",riskReward1:1.5,riskReward2:2.5});
  const plan=calculateExitPlan({quantity:0.0004,policy,policySource:"automatic",tp1Price:10,tp2Price:12,stopPrice:8,currentPrice:10.5,priceIsFresh:true,sellable:true});
  expect(plan.tp1Quantity).toBe(0);
  expect(plan.notes.join(" ")).toContain("US$0.01 minimum sell amount");
  expect(plan.decision.status).toBe("hold");
 });
 it("uses recorded sell stage and does not repeat TP1",()=>{
  const policy={...standard("AAPL","USD",70)!,tp1Filled:true};
  const p=calculateExitPlan({quantity:70,policy,currentPrice:121,priceIsFresh:true,tp1Price:120,tp2Price:140,stopPrice:90});
  expect(p.tp1AlreadyFilled).toBe(true);expect(p.tp1Quantity).toBe(0);expect(p.tp2QuantityAfterTp1).toBe(70);expect(p.decision.status).toBe("hold");
 });
 it("rounds TP1 down to the known lot size and assigns the balance to TP2",()=>{
  const p=calculateExitPlan({quantity:155,policy:{tp1Fraction:.3,lotSize:10},tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.tp1Quantity).toBe(40);expect(p.tp1Remaining).toBe(115);expect(p.tp2QuantityAfterTp1).toBe(115);
 });
 it("does not invent quantities when automatic sizing is unavailable",()=>{
  const p=calculateExitPlan({quantity:100,policy:null,tp1Price:10,tp2Price:12,stopPrice:8});
  expect(p.configured).toBe(false);expect(p.tp1Quantity).toBeNull();expect(p.slQuantity).toBe(100);
 });
 it("automatically signals a partial TP1 exit only on a fresh dated close",()=>{
  const p=calculateExitPlan({quantity:10,policy:standard("AAPL","USD",10),policySource:"automatic",currentPrice:205,priceIsFresh:true,sellable:true,tp1Price:200,tp2Price:220,stopPrice:150});
  expect(p.decision).toMatchObject({status:"sell_tp1_partial",quantity:3,triggerPrice:200});
 });
 it("prioritises stop loss and sells the full current position",()=>{
  const p=calculateExitPlan({quantity:700,policy:{tp1Fraction:.3,lotSize:100,tp1Filled:true},currentPrice:8,priceIsFresh:true,sellable:true,tp1Price:12,tp2Price:14,stopPrice:9});
  expect(p.decision).toMatchObject({status:"sell_all_stop",quantity:700,triggerPrice:9});
 });
 it("uses the full current holding when TP2 is reached before TP1",()=>{
  const p=calculateExitPlan({quantity:1000,policy:{tp1Fraction:.3,lotSize:100},currentPrice:14,priceIsFresh:true,sellable:true,tp1Price:12,tp2Price:14,stopPrice:9});
  expect(p.decision).toMatchObject({status:"sell_tp2_remaining",quantity:1000,triggerPrice:14});
 });
 it("withholds exit triggers on stale prices or non-sellable holdings",()=>{
  const base={quantity:1000,policy:{tp1Fraction:.3,lotSize:100},currentPrice:12.5,tp1Price:12,tp2Price:14,stopPrice:9};
  expect(calculateExitPlan({...base,priceIsFresh:false,sellable:true}).decision.status).toBe("unavailable");
  expect(calculateExitPlan({...base,priceIsFresh:true,sellable:false}).decision.status).toBe("unavailable");
 });
});

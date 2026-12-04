import {describe,expect,it} from "vitest";
import {classifyDropCause,type LoserCandle} from "../src/calc/losers/drop-cause";
function fixture(kind:"market"|"gap"|"drift"|"capitulation"):{stock:LoserCandle[];benchmark:LoserCandle[]}{
 const stock:LoserCandle[]=[],benchmark:LoserCandle[]=[];let close=100,marketClose=100;
 for(let i=0;i<80;i++){
  const date=new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10);
  const marketReturn=i===79&&kind==="market"?-0.01:(i%2?0.001:-0.001);
  const stockReturn=i===79?(kind==="market"?-0.01:-0.12):marketReturn+(i%3-1)*0.0001;
  const nextMarket=marketClose*(1+marketReturn),nextClose=close*(1+stockReturn);
  const open=i===79&&kind==="gap"?close*0.89:close;
  const low=i===79&&kind==="capitulation"?nextClose*0.99:i===79?nextClose*0.97:Math.min(close,nextClose)*0.999;
  const high=i===79&&kind==="capitulation"?close:i===79?Math.max(open,nextClose)*1.01:Math.max(close,nextClose)*1.001;
  stock.push({date,open,high,low,close:nextClose,volume:i===79?(kind==="capitulation"?5000:kind==="gap"?3000:1000):1000});
  benchmark.push({date,open:marketClose,high:Math.max(marketClose,nextMarket)*1.001,low:Math.min(marketClose,nextMarket)*0.999,close:nextMarket,volume:1000});
  close=nextClose;marketClose=nextMarket;
 }
 return {stock,benchmark};
}
describe("Daily Losers drop-cause classification",()=>{
 it("classifies a benchmark-explained decline as market-wide",()=>{const data=fixture("market");expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("market_wide");});
 it("classifies a residual opening gap with elevated volume",()=>{const data=fixture("gap");expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("gap_event");});
 it("classifies quiet residual selling as drift",()=>{const data=fixture("drift");expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("drift_selloff");});
 it("classifies high-volume close near the low as capitulation",()=>{const data=fixture("capitulation");expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("capitulation");});
 it("uses a conservative ATR fallback when benchmark data is missing",()=>{const data=fixture("drift"),result=classifyDropCause(data.stock,null);expect(result.benchmarkAvailable).toBe(false);expect(["large_unexplained","unclassified"]).toContain(result.dropCause);expect(result.residualZ).toBeNull();});
 it("does not classify insufficient or invalid candles",()=>{expect(classifyDropCause([],null).dropCause).toBe("unclassified");const data=fixture("drift");data.stock[data.stock.length-1].close=Number.NaN;expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("unclassified");});
});

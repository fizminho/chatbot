import {describe,expect,it} from "vitest";
import {classifyDropCause,type LoserCandle} from "../src/calc/losers/drop-cause";
import {classifyResidualDropCause} from "../src/calc/losers/residual-classification";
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
 it("keeps residual-cause severity monotonic as residual Z becomes more negative",()=>{
  const zValues=[0,-1,-1.49,-1.5,-1.75,-1.99,-2,-2.5,-3,-4];
  const cases=[{gapShare:0.8,relVolume:2.5,closeInLowerQuarter:false},{gapShare:0.2,relVolume:1.2,closeInLowerQuarter:false},{gapShare:null,relVolume:3.5,closeInLowerQuarter:true},{gapShare:null,relVolume:0.8,closeInLowerQuarter:false}];
  const severity=(cause:string)=>cause==="market_wide"?0:cause==="unclassified"?1:2;
  for(const evidence of cases){let prior=-1;for(const residualZ of zValues){const current=severity(classifyResidualDropCause({...evidence,residualZ}));expect(current).toBeGreaterThanOrEqual(prior);prior=current;}}
 });
 it("returns unclassified for missing or non-finite residual evidence",()=>{
  expect(classifyResidualDropCause({residualZ:null,gapShare:1,relVolume:5,closeInLowerQuarter:true})).toBe("unclassified");
  expect(classifyResidualDropCause({residualZ:Number.NaN,gapShare:1,relVolume:5,closeInLowerQuarter:true})).toBe("unclassified");
 });
 it("does not classify insufficient or invalid candles",()=>{expect(classifyDropCause([],null).dropCause).toBe("unclassified");const data=fixture("drift");data.stock[data.stock.length-1].close=Number.NaN;expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("unclassified");});
});

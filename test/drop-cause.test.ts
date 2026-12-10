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
 it("rejects zero or negative latest prices and malformed OHLC ranges",()=>{for(const close of [0,-1,Number.NaN]){const data=fixture("drift");data.stock[data.stock.length-1].close=close;expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("unclassified");}const malformed=fixture("drift");malformed.stock[79].close=malformed.stock[79].high+1;expect(classifyDropCause(malformed.stock,malformed.benchmark).dropCause).toBe("unclassified");});
 it("does not let negative historical volume distort relative volume",()=>{const data=fixture("gap");data.stock[60].volume=-100;const result=classifyDropCause(data.stock,data.benchmark);expect(result.relVolume).toBeNull();expect(result.dropCause).not.toBe("gap_event");});
 it("treats an invalid opening price as missing gap evidence",()=>{const data=fixture("gap");data.stock[79].open=0;const result=classifyDropCause(data.stock,data.benchmark);expect(result.gapPct).toBeNull();expect(result.gapShare).toBeNull();});
 it("fails closed without aligned benchmark returns or usable beta",()=>{const data=fixture("drift"),misaligned=data.benchmark.map((candle,index)=>({...candle,date:"2030-01-"+String(index+1).padStart(2,"0")}));const flat=data.benchmark.map(candle=>({...candle,close:100}));for(const benchmark of [[],misaligned,flat]){const result=classifyDropCause(data.stock,benchmark);expect(result.benchmarkAvailable).toBe(false);expect(result.beta60).toBeNull();expect(result.residualZ).toBeNull();expect(["large_unexplained","unclassified"]).toContain(result.dropCause);}});
 it("does not classify insufficient or invalid candles",()=>{expect(classifyDropCause([],null).dropCause).toBe("unclassified");const data=fixture("drift");data.stock[data.stock.length-1].close=Number.NaN;expect(classifyDropCause(data.stock,data.benchmark).dropCause).toBe("unclassified");});
});

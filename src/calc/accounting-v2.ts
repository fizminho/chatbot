export type AccountingCurrency = "USD" | "MYR";
export interface AccountingTradeV2 {
  id: number;
  ticker: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  fee: number;
  ts?: string | null;
  currency?: AccountingCurrency | null;
  usdMyrRate?: number | null;
}
export interface SplitEventV2 { date: string; ratio: number }
export interface FifoReplayInput {
  ticker: string;
  currency: AccountingCurrency;
  asOfDate: string;
  currentQuantity: number;
  currentPrice: number | null;
  currentFxRate?: number | null;
  trades: AccountingTradeV2[];
  splits?: SplitEventV2[];
}
export interface FifoOpenLotV2 {
  quantity: number;
  buyDate: string;
  buyPrice: number;
  buyFeePerShare: number;
  costPrice: number;
  usdMyrRate: number | null;
}
export interface FifoReplayResult {
  ticker: string;
  currency: AccountingCurrency;
  historyComplete: boolean;
  quantityReplayed: number;
  splitAdjustedTradeCount: number;
  realizedPnlNative: number | null;
  matchedSellQuantity: number;
  unrealizedPnlNative: number | null;
  totalReturnPnlNative: number | null;
  realizedPriceEffectMyr: number | null;
  realizedFxEffectMyr: number | null;
  realizedSellFeesMyr: number | null;
  unrealizedPriceEffectMyr: number | null;
  unrealizedFxEffectMyr: number | null;
  fxEffectAvailable: boolean;
  openLots: FifoOpenLotV2[];
  notes: string[];
}
export interface PortfolioSnapshotV2 {
  snapshotDate: string;
  recordedAt?: string;
  totalValue: number | null;
  netExternalFlow: number;
  completeness: "complete" | "incomplete" | "manual_data";
}
export interface ExternalCashFlowV2 { date: string; amount: number; timestamp?: string }
export interface ReturnMetricV2 {
  status: "ready" | "insufficient_history" | "incomplete_data";
  annualizedReturnPct: number | null;
  totalReturnPct: number | null;
  observationCount: number;
  startDate: string | null;
  endDate: string | null;
}
export interface DividendRecordV2 {
  ticker: string;
  currency: AccountingCurrency;
  grossAmount: number;
  taxAmount: number;
  netAmount: number;
  payDate: string;
}
export interface DividendIncomeV2 {
  byTicker: Array<{ticker:string;currency:AccountingCurrency;grossAmount:number;taxAmount:number;netAmount:number}>;
  byCurrency: Array<{currency:AccountingCurrency;grossAmount:number;taxAmount:number;netAmount:number}>;
}

const EPSILON=1e-8;
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
const validDate=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(value+"T00:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;};
const dateOf=(value:string|null|undefined)=>typeof value==="string"&&value.length>=10&&validDate(value.slice(0,10))?value.slice(0,10):null;
const round=(value:number,digits=6)=>Number(value.toFixed(digits));

interface MutableLot extends FifoOpenLotV2 { currency:AccountingCurrency }

export function replayFifoTradesV2(input:FifoReplayInput):FifoReplayResult {
  const notes:string[]=[];
  const splitEvents=(input.splits??[]).filter(s=>s.date<=input.asOfDate).slice().sort((a,b)=>a.date.localeCompare(b.date));
  let splitHistoryComplete=splitEvents.every(s=>validDate(s.date)&&finite(s.ratio)&&s.ratio>0);
  const trades=input.trades.filter(t=>t.ticker.trim().toUpperCase()===input.ticker.trim().toUpperCase()).slice().sort((a,b)=>{
    const da=dateOf(a.ts),db=dateOf(b.ts);
    if(da&&db&&da!==db)return da.localeCompare(db);
    return a.id-b.id;
  });
  const lots:MutableLot[]=[];
  let realizedPnl=0,realizedPrice=0,realizedFx=0,realizedSellFees=0,matchedSellQuantity=0;
  let realizedPriceAvailable=true,realizedFxAvailable=true,realizedSellFeesAvailable=true;
  let validTrades=trades.length>0,splitAdjustedTradeCount=0;
  for(const trade of trades){
    const tradeDate=dateOf(trade.ts);
    if(!tradeDate){validTrades=false;splitHistoryComplete=false;continue;}
    if(tradeDate>input.asOfDate)continue;
    if(!finite(trade.qty)||trade.qty<=0||!finite(trade.price)||trade.price<=0||!finite(trade.fee)||trade.fee<0||
       (trade.side!=="buy"&&trade.side!=="sell")||(trade.currency&&trade.currency!==input.currency)){
      validTrades=false;continue;
    }
    let ratio=1;
    for(const split of splitEvents){
      if(!validDate(split.date)||!finite(split.ratio)||split.ratio<=0){splitHistoryComplete=false;continue;}
      if(split.date>tradeDate&&split.date<=input.asOfDate)ratio*=split.ratio;
    }
    if(!finite(ratio)||ratio<=0){validTrades=false;continue;}
    if(Math.abs(ratio-1)>EPSILON)splitAdjustedTradeCount++;
    const qty=trade.qty*ratio,price=trade.price/ratio,feePerShare=trade.fee/qty;
    const tradeFx=input.currency==="MYR"?1:(finite(trade.usdMyrRate)&&trade.usdMyrRate>0?trade.usdMyrRate:null);
    if(trade.side==="buy"){
      lots.push({quantity:qty,buyDate:tradeDate,buyPrice:price,buyFeePerShare:feePerShare,
        costPrice:price+feePerShare,usdMyrRate:tradeFx,currency:input.currency});
      continue;
    }
    let remaining=qty;
    while(remaining>EPSILON&&lots.length){
      const lot=lots[0],matched=Math.min(lot.quantity,remaining);
      const grossAfterBuyCost=(price-lot.costPrice)*matched;
      matchedSellQuantity+=matched;
      realizedPnl+=grossAfterBuyCost-feePerShare*matched;
      if(input.currency==="MYR"){
        realizedPrice+=grossAfterBuyCost;
        realizedFx+=0;
        realizedSellFees+=feePerShare*matched;
      }else if(lot.usdMyrRate!==null&&tradeFx!==null){
        realizedPrice+=grossAfterBuyCost*lot.usdMyrRate;
        realizedFx+=price*matched*(tradeFx-lot.usdMyrRate);
        realizedSellFees+=feePerShare*matched*tradeFx;
      }else{
        realizedPriceAvailable=false;realizedFxAvailable=false;realizedSellFeesAvailable=false;
      }
      lot.quantity-=matched;remaining-=matched;
      if(lot.quantity<=EPSILON)lots.shift();
    }
    if(remaining>EPSILON){validTrades=false;notes.push("A sell exceeds the available FIFO lots.");}
  }
  const quantityReplayed=lots.reduce((sum,lot)=>sum+lot.quantity,0);
  const quantityMatches=finite(input.currentQuantity)&&input.currentQuantity>=0&&
    Math.abs(quantityReplayed-input.currentQuantity)<=Math.max(0.000001,input.currentQuantity*0.00001);
  const historyComplete=validTrades&&splitHistoryComplete&&quantityMatches;
  if(!quantityMatches)notes.push("Replayed FIFO quantity does not match the current holding quantity.");
  if(!splitHistoryComplete)notes.push("Split-adjusted history is incomplete because a split or trade date is invalid.");
  if(!validTrades)notes.push("Trade history contains invalid or unmatched records.");
  if(!trades.length)notes.push("No trade history is available for FIFO replay.");

  const currentPrice=finite(input.currentPrice)&&input.currentPrice>0?input.currentPrice:null;
  const unrealizedPnl=lots.length===0?0:currentPrice!==null
    ?lots.reduce((sum,lot)=>sum+(currentPrice-lot.costPrice)*lot.quantity,0):null;
  let unrealizedPrice=0,unrealizedFx=0,unrealizedPriceAvailable=true,unrealizedFxAvailable=true;
  if(input.currency==="USD"&&lots.length>0&&currentPrice===null){unrealizedPriceAvailable=false;unrealizedFxAvailable=false;}
  if(input.currency==="MYR"&&currentPrice!==null&&unrealizedPnl!==null){unrealizedPrice=unrealizedPnl;unrealizedFx=0;}
  else if(input.currency==="USD"&&currentPrice!==null&&unrealizedPnl!==null){
    for(const lot of lots){
      if(lot.usdMyrRate===null){unrealizedPriceAvailable=false;unrealizedFxAvailable=false;continue;}
      unrealizedPrice+=(currentPrice-lot.costPrice)*lot.quantity*lot.usdMyrRate;
      if(finite(input.currentFxRate)&&input.currentFxRate>0){
        unrealizedFx+=currentPrice*lot.quantity*(input.currentFxRate-lot.usdMyrRate);
      }else unrealizedFxAvailable=false;
    }
  }
  // Matched sale lots remain useful even when the open quantity does not reconcile.
  // Do not invent zero realised P/L when an incomplete history has no matched sales.
  const realizedKnown=matchedSellQuantity>EPSILON||historyComplete;
  const realizedNative=realizedKnown?round(realizedPnl):null;
  const unrealizedNative=historyComplete&&unrealizedPnl!==null?round(unrealizedPnl):null;
  const totalReturn=realizedNative!==null&&unrealizedNative!==null?round(realizedNative+unrealizedNative):null;
  const fxEffectAvailable=input.currency==="MYR"||
    (historyComplete&&realizedPriceAvailable&&realizedFxAvailable&&realizedSellFeesAvailable&&unrealizedPriceAvailable&&unrealizedFxAvailable);
  return {
    ticker:input.ticker,currency:input.currency,historyComplete,quantityReplayed:round(quantityReplayed,8),
    splitAdjustedTradeCount:splitAdjustedTradeCount,realizedPnlNative:realizedNative,matchedSellQuantity:round(matchedSellQuantity,8),unrealizedPnlNative:unrealizedNative,
    totalReturnPnlNative:totalReturn,
    realizedPriceEffectMyr:realizedKnown&&realizedPriceAvailable?round(realizedPrice):null,
    realizedFxEffectMyr:realizedKnown&&realizedFxAvailable?round(realizedFx):null,
    realizedSellFeesMyr:realizedKnown&&realizedSellFeesAvailable?round(realizedSellFees):null,
    unrealizedPriceEffectMyr:historyComplete&&unrealizedPriceAvailable&&unrealizedPnl!==null?round(unrealizedPrice):null,
    unrealizedFxEffectMyr:historyComplete&&unrealizedFxAvailable&&unrealizedPnl!==null?round(unrealizedFx):null,
    fxEffectAvailable,openLots:historyComplete?lots.map(({currency:_,...lot})=>({...lot,quantity:round(lot.quantity,8)})):[],
    notes,
  };
}

export function calculateXirrV2(cashFlows:ExternalCashFlowV2[]):number|null {
  const grouped=new Map<string,number>();
  for(const flow of cashFlows??[]){
    if(!validDate(flow.date)||!finite(flow.amount))return null;
    grouped.set(flow.date,(grouped.get(flow.date)??0)+flow.amount);
  }
  const flows=[...grouped].map(([date,amount])=>({date,amount})).filter(f=>Math.abs(f.amount)>EPSILON).sort((a,b)=>a.date.localeCompare(b.date));
  if(flows.length<2||!flows.some(f=>f.amount<0)||!flows.some(f=>f.amount>0))return null;
  const start=Date.parse(flows[0].date+"T00:00:00Z");
  const years=flows.map(f=>(Date.parse(f.date+"T00:00:00Z")-start)/(365*86400000));
  const npv=(rate:number)=>flows.reduce((sum,f,i)=>sum+f.amount/Math.pow(1+rate,years[i]),0);
  const derivative=(rate:number)=>flows.reduce((sum,f,i)=>i===0?sum:sum-years[i]*f.amount/Math.pow(1+rate,years[i]+1),0);
  let guess=0.1;
  for(let i=0;i<100;i++){
    const value=npv(guess);
    if(!Number.isFinite(value))break;
    if(Math.abs(value)<1e-7)return round(guess,8);
    const slope=derivative(guess);
    if(!Number.isFinite(slope)||Math.abs(slope)<1e-12)break;
    const next=guess-value/slope;
    if(!Number.isFinite(next)||next<=-0.9999||next>1e6)break;
    if(Math.abs(next-guess)<1e-9)return round(next,8);
    guess=next;
  }
  let low=-0.9999,high=1,lowValue=npv(low),highValue=npv(high);
  while(Number.isFinite(lowValue)&&Number.isFinite(highValue)&&Math.sign(lowValue)===Math.sign(highValue)&&high<1e6){
    high=high*2+1;highValue=npv(high);
  }
  if(!Number.isFinite(lowValue)||!Number.isFinite(highValue)||Math.sign(lowValue)===Math.sign(highValue))return null;
  for(let i=0;i<100;i++){
    const mid=(low+high)/2,value=npv(mid);
    if(!Number.isFinite(value))return null;
    if(Math.abs(value)<1e-7||Math.abs(high-low)<1e-9)return round(mid,8);
    if(Math.sign(lowValue)!==Math.sign(value)){high=mid;highValue=value;}else{low=mid;lowValue=value;}
  }
  return null;
}

export function calculateTimeWeightedReturnV2(snapshots:PortfolioSnapshotV2[],asOfDate?:string,maxGapDays=7):ReturnMetricV2 {
  const rows=(snapshots??[]).filter(s=>!asOfDate||s.snapshotDate<=asOfDate).slice().sort((a,b)=>a.snapshotDate.localeCompare(b.snapshotDate));
  const invalid=rows.some((s,i)=>!validDate(s.snapshotDate)||!finite(s.totalValue)||s.totalValue!<=0||
    !finite(s.netExternalFlow)||s.completeness!=="complete"||(i>0&&((Date.parse(s.snapshotDate+"T00:00:00Z")-Date.parse(rows[i-1].snapshotDate+"T00:00:00Z"))/86400000>maxGapDays||s.snapshotDate<=rows[i-1].snapshotDate)));
  if(rows.length<2)return {status:"insufficient_history",annualizedReturnPct:null,totalReturnPct:null,observationCount:rows.length,startDate:rows[0]?.snapshotDate??null,endDate:rows[rows.length-1]?.snapshotDate??null};
  if(invalid)return {status:"incomplete_data",annualizedReturnPct:null,totalReturnPct:null,observationCount:rows.length,startDate:rows[0].snapshotDate,endDate:rows[rows.length-1].snapshotDate};
  let growth=1;
  for(let i=1;i<rows.length;i++){
    const periodReturn=(rows[i].totalValue!-rows[i].netExternalFlow)/rows[i-1].totalValue!-1;
    if(!finite(periodReturn)||periodReturn<=-1)return {status:"incomplete_data",annualizedReturnPct:null,totalReturnPct:null,observationCount:rows.length,startDate:rows[0].snapshotDate,endDate:rows[rows.length-1].snapshotDate};
    growth*=1+periodReturn;
  }
  const days=(Date.parse(rows[rows.length-1].snapshotDate+"T00:00:00Z")-Date.parse(rows[0].snapshotDate+"T00:00:00Z"))/86400000;
  const annualized=days>=30?Math.pow(growth,365/days)-1:null;
  return {status:"ready",annualizedReturnPct:annualized===null?null:round(annualized*100,6),totalReturnPct:round((growth-1)*100,6),
    observationCount:rows.length,startDate:rows[0].snapshotDate,endDate:rows[rows.length-1].snapshotDate};
}

/** Cash-flow ledger amounts use portfolio perspective: deposits are positive and withdrawals negative. */
export function calculateXirrFromSnapshotsV2(
  snapshots:PortfolioSnapshotV2[],externalFlows:ExternalCashFlowV2[],asOfDate?:string,
):ReturnMetricV2 {
  // XIRR uses the exact external cash-flow ledger, so intermediate snapshot gaps do not invalidate it.
  // Only the initial and terminal valuation anchors must be complete.
  // Keep incomplete observations in the timeline so a newer incomplete snapshot
  // cannot be silently skipped in favour of an older valuation anchor.
  const rows=(snapshots??[]).filter(s=>!asOfDate||s.snapshotDate<=asOfDate)
    .slice().sort((a,b)=>a.snapshotDate.localeCompare(b.snapshotDate));
  const base={observationCount:rows.length,startDate:rows[0]?.snapshotDate??null,endDate:rows[rows.length-1]?.snapshotDate??null};
  if(rows.length<2)return {status:"insufficient_history",annualizedReturnPct:null,totalReturnPct:null,...base};
  if(rows.some((row,index)=>!validDate(row.snapshotDate)||(index>0&&row.snapshotDate===rows[index-1].snapshotDate))){
    return {status:"incomplete_data",annualizedReturnPct:null,totalReturnPct:null,...base};
  }
  const first=rows[0],last=rows[rows.length-1];
  const validAnchor=(row:PortfolioSnapshotV2)=>row.completeness==="complete"&&finite(row.totalValue)&&row.totalValue>0;
  if(!validAnchor(first)||!validAnchor(last)){
    return {status:"incomplete_data",annualizedReturnPct:null,totalReturnPct:null,...base};
  }
  const flows:ExternalCashFlowV2[]=[{date:first.snapshotDate,amount:-first.totalValue!}];
  for(const flow of externalFlows??[]){
    if(!validDate(flow.date)||!finite(flow.amount)||(flow.timestamp!==undefined&&!Number.isFinite(Date.parse(flow.timestamp))))
      return {status:"incomplete_data",annualizedReturnPct:null,totalReturnPct:null,...base};
    const afterStart=flow.timestamp&&first.recordedAt?flow.timestamp>first.recordedAt:flow.date>first.snapshotDate;
    if(afterStart&&flow.date<=last.snapshotDate)flows.push({date:flow.date,amount:-flow.amount});
  }
  flows.push({date:last.snapshotDate,amount:last.totalValue!});
  const xirr=calculateXirrV2(flows);
  return {status:xirr===null?"incomplete_data":"ready",annualizedReturnPct:xirr===null?null:round(xirr*100,6),totalReturnPct:null,...base};
}

export function aggregateDividendIncomeV2(records:DividendRecordV2[],asOfDate:string):DividendIncomeV2 {
  const byTicker=new Map<string,{ticker:string;currency:AccountingCurrency;grossAmount:number;taxAmount:number;netAmount:number}>();
  const byCurrency=new Map<AccountingCurrency,{currency:AccountingCurrency;grossAmount:number;taxAmount:number;netAmount:number}>();
  for(const row of records??[]){
    if(!validDate(row.payDate)||row.payDate>asOfDate||!finite(row.grossAmount)||row.grossAmount<0||
      !finite(row.taxAmount)||row.taxAmount<0||!finite(row.netAmount)||row.netAmount<0||
      Math.abs(row.grossAmount-row.taxAmount-row.netAmount)>0.02)continue;
    const key=row.currency+":"+row.ticker;
    const ticker=byTicker.get(key)??{ticker:row.ticker,currency:row.currency,grossAmount:0,taxAmount:0,netAmount:0};
    ticker.grossAmount+=row.grossAmount;ticker.taxAmount+=row.taxAmount;ticker.netAmount+=row.netAmount;byTicker.set(key,ticker);
    const currency=byCurrency.get(row.currency)??{currency:row.currency,grossAmount:0,taxAmount:0,netAmount:0};
    currency.grossAmount+=row.grossAmount;currency.taxAmount+=row.taxAmount;currency.netAmount+=row.netAmount;byCurrency.set(row.currency,currency);
  }
  const tickerRows=[...byTicker.values()].map(row=>({...row,grossAmount:round(row.grossAmount,4),
    taxAmount:round(row.taxAmount,4),netAmount:round(row.netAmount,4)})).sort((a,b)=>a.ticker.localeCompare(b.ticker));
  const currencyRows=[...byCurrency.values()].map(row=>({...row,grossAmount:round(row.grossAmount,4),
    taxAmount:round(row.taxAmount,4),netAmount:round(row.netAmount,4)})).sort((a,b)=>a.currency.localeCompare(b.currency));
  return {byTicker:tickerRows,byCurrency:currencyRows};
}

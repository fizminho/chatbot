import { useEffect, useState } from "react";
import { analyseOpportunity, loadLoserQueueStatus, loadLoserResearchBatch, loadLosers, type LoserMarket } from "../api/research";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";\nimport "./losers-v2.css";
const money=(v:number|null|undefined,c:string)=>v==null||!Number.isFinite(v)?"N/A":new Intl.NumberFormat("en-MY",{style:"currency",currency:c,maximumFractionDigits:2}).format(v);
export function Opportunities(){
 const [markets,setMarkets]=useState<LoserMarket[]>([]),[busy,setBusy]=useState<"US"|"MY"|null>(null),[v2Busy,setV2Busy]=useState<"US"|"MY"|null>(null),[status,setStatus]=useState(""),[error,setError]=useState("");
 const [usBudget,setUsBudget]=useState("500"),[myBudget,setMyBudget]=useState("500");
 const [ticker,setTicker]=useState(""),[currency,setCurrency]=useState<"USD"|"MYR">("MYR"),[spend,setSpend]=useState("500"),[result,setResult]=useState<Record<string,any>|null>(null);
 useEffect(()=>{const c=new AbortController();Promise.all([loadLosers("US","0",c.signal),loadLosers("MY","0",c.signal)]).then(rows=>setMarkets(rows.flatMap(r=>r.markets))).catch(e=>{if(!c.signal.aborted)setError(e.message||"Saved lists unavailable")});return()=>c.abort()},[]);
 function updateMarket(market:"US"|"MY",updated:LoserMarket){setMarkets(rows=>[...rows.filter(x=>x.market!==market),updated].sort((a,b)=>a.market==="US"?-1:1))}
 async function runV1(market:"US"|"MY",data:LoserMarket){
  const budget=Number(market==="US"?usBudget:myBudget),ccy=market==="US"?"USD":"MYR";
  if(!Number.isFinite(budget)||budget<=0)throw new Error("Enter a positive "+ccy+" V1 assessment budget.");
  const candidates=data.candidates||[];if(!candidates.length)throw new Error("No shortlisted "+market+" candidates are available.");
  let completed=0,failed=0;
  for(let offset=0;offset<candidates.length;offset+=2){
   const batch=candidates.slice(offset,offset+2);
   await Promise.all(batch.map(async candidate=>{
    try{
     const analysis=await analyseOpportunity({ticker:candidate.ticker,assetType:"equity",currency:ccy,volatilityClass:"normal",quantity:null,spend:budget});
     candidate.analysisResult={status:"success",verdict:analysis.analysis?.verdict};
    }catch(e){candidate.analysisResult={status:"failure",verdict:e instanceof Error?e.message:"Unavailable"};failed++}
    completed++;updateMarket(market,{...data,candidates:[...candidates]});
    setStatus(market+" V1 assessment "+completed+"/"+candidates.length+" · "+failed+" unavailable.");
   }));
  }
  data.v1AnalysisAt=new Date().toISOString();updateMarket(market,{...data,candidates:[...candidates]});
  setStatus(market+" V1 assessment complete · "+completed+" candidates · "+failed+" unavailable.");
 }
 async function refresh(m:"US"|"MY"){
  setBusy(m);setError("");setStatus("Refreshing "+m+" provider list…");
  try{const r=await loadLosers(m,"1"),item=r.markets.find(x=>x.market===m);if(!item)throw new Error("No "+m+" market response returned.");updateMarket(m,item);await runV1(m,item)}
  catch(e){setError(e instanceof Error?e.message:"Refresh failed")}
  finally{setBusy(null)}
 }
 async function assess(m:"US"|"MY"){
  const data=markets.find(x=>x.market===m);if(!data){setError("Refresh the "+m+" list first.");return}
  setBusy(m);setError("");try{await runV1(m,data)}catch(e){setError(e instanceof Error?e.message:"V1 assessment failed")}finally{setBusy(null)}
 }
 async function refreshV2(m:"US"|"MY"){
  const existing=markets.find(x=>x.market===m);
  if(!existing){setError("Refresh the "+m+" provider list before running V2.");return;}
  setV2Busy(m);setError("");setStatus(m+" V2: checking the queued provider session. V1 and provider data are unchanged.");
  try{
   const initial=await loadLoserQueueStatus();
   const expected=Math.max(0,initial.markets[m]?.ready??0);
   let processed=0,rejected=0,deferred=0,batches=0,errors=0;
   for(let i=0;i<30;i++){
    const batch=await loadLoserResearchBatch(m,2);batches++;
    const claimed=batch.baselineQueueClaimed??0;
    processed+=batch.baselineQueueProcessed??0;rejected+=batch.baselineQueueRejected??0;deferred+=batch.baselineQueueDeferred??0;
    setStatus(m+" V2 progress: "+(processed+rejected)+"/"+expected+" processed · "+rejected+" rejected · "+deferred+" deferred · "+batches+" batches.");
    if(!claimed)break;
    if(batch.baselineQueueErrors){errors+=batch.baselineQueueErrors;if(errors>=3)throw new Error("V2 queue stopped after repeated batch errors.");}
   }
   const refreshed=await loadLosers(m,"assessments"),updated=refreshed.markets.find(x=>x.market===m);
   if(!updated)throw new Error("V2 assessment response did not include "+m+".");
   updateMarket(m,updated);
   const queue=await loadLoserQueueStatus();
   const remaining=queue.markets[m]?.ready??0;
   setStatus(m+" V2 refresh complete: "+processed+" assessed · "+rejected+" rejected · "+deferred+" deferred · "+remaining+" ready in queue. V1 results and provider snapshot were not refreshed.");
  }catch(e){setError(e instanceof Error?e.message:"V2 refresh failed.");}
  finally{setV2Busy(null);}
 }
 async function analyse(){setError("");setResult(null);try{setResult(await analyseOpportunity({ticker:ticker.trim().toUpperCase(),assetType:"equity",currency,volatilityClass:"auto",quantity:null,spend:Number(spend)}))}catch(e){setError(e instanceof Error?e.message:"Analysis failed")}}
 return <main className="dashboard-main research-screen"><div className="dashboard-heading"><div><p className="eyebrow">IDEA DISCOVERY</p><h1>Opportunities</h1><p className="muted">Separate Bursa and US decliner lists. Refresh and V1 assessment are independent per market. The Worker retains liquidity, Yahoo symbol and portfolio-fit rules.</p></div></div>
 <section className="dashboard-section"><SectionHeading eyebrow="01 / Market lists" title="Daily losers" description="Cached lists remain visible until refreshed. A decliner is a research candidate, not a buy signal."/><div className="research-market-grid">{(["US","MY"] as const).map(m=>{const d=markets.find(x=>x.market===m),cc=m==="US"?"USD":"MYR",budget=m==="US"?usBudget:myBudget,setBudget=m==="US"?setUsBudget:setMyBudget;return <Card key={m}><div className="research-actions"><div><h3>{m==="US"?"United States · USD":"Bursa Malaysia · MYR"}</h3><StatusBadge>{d?d.candidates?.length+" shortlisted":"Loading"}</StatusBadge></div><div className="research-market-actions"><Button size="small" variant="secondary" disabled={busy!==null||v2Busy!==null} onClick={()=>refresh(m)}>{busy===m?"Working…":"Refresh "+(m==="US"?"US":"Bursa")+" list + V1"}</Button><Button size="small" variant="secondary" disabled={busy!==null||v2Busy!==null||!d?.candidates?.length} onClick={()=>refreshV2(m)}>{v2Busy===m?"Processing V2…":"Refresh "+(m==="US"?"US":"Bursa")+" V2"}</Button></div></div><label className="research-budget">V1 analysis budget ({cc})<input type="number" min="0.01" step="any" value={budget} onChange={e=>setBudget(e.target.value)}/></label><Button size="small" variant="secondary" disabled={busy!==null||!d?.candidates?.length} onClick={()=>assess(m)}>Run V1 assessment on cached list</Button>{d?.error?<p className="form-warning">{d.error}</p>:<><small className="muted">{d?.source??"Loading saved list"}{d?.fetchedAt?" · "+new Date(d.fetchedAt).toLocaleString("en-MY"):""}{d?.v1AnalysisAt?" · V1 assessed "+new Date(d.v1AnalysisAt).toLocaleString("en-MY"):""}</small>{d?.candidates?.length?<div className="research-candidate-list">{d.candidates.slice(0,12).map(x=><div className="research-candidate" key={x.ticker}><div><strong>{x.ticker}</strong><small>{x.name}</small></div><span>{x.changePercent==null?"N/A":x.changePercent.toFixed(2)+"%"}</span><span className="loser-v1-result">V1 · {x.analysisResult?.status==="success"?String(x.analysisResult.verdict??"Assessed").replaceAll("_"," "):x.analysisResult?.status==="failure"?"Unavailable":x.liquidityStatus??"Not assessed"}</span><span className="loser-v2-result">V2 · {String(x.losersV2?.plan?.losersVerdict??"Not assessed").replaceAll("_"," ")}</span><small>{money(x.tradedValue,cc)}</small></div>)}</div>:<EmptyState title="No saved candidates" description="Refresh this market to fetch its provider list."/>}</>}</Card>})}</div>{status&&<p className="muted" role="status">{status}</p>}</section>
 <section className="dashboard-section"><SectionHeading eyebrow="02 / Potential buy analysis" title="Analyse a ticker" description="The Worker resolves Bursa Yahoo symbols and calculates fees, combined USD + MYR buying power, portfolio fit and hypothetical risk levels."/><Card><div className="research-form"><label>Ticker<input value={ticker} onChange={e=>setTicker(e.target.value)} placeholder="e.g. 0480"/></label><label>Currency<select value={currency} onChange={e=>setCurrency(e.target.value as "USD"|"MYR")}><option value="MYR">MYR · Bursa</option><option value="USD">USD · US</option></select></label><label>Budget ({currency})<input type="number" min="0.01" step="any" value={spend} onChange={e=>setSpend(e.target.value)}/></label><Button disabled={!ticker.trim()||!(Number(spend)>0)} onClick={analyse}>Analyse opportunity</Button></div>{result&&<div className="research-result"><StatusBadge>{String(result.analysis?.verdict??"Unavailable").replaceAll("_"," ")}</StatusBadge><h3>{result.name??ticker} · {result.ticker}</h3><p className="muted">{result.yahooSymbol} · {result.asOf} · {result.freshness?.status}</p><dl className="dashboard-definition-list">{[["Combined buying power",result.cash?.complete?money(result.cash.available,currency):"Unverified"],["Estimated spend",money(result.analysis?.estimatedSpend,currency)],["Estimated quantity",result.analysis?.estimatedQuantity??"N/A"],["Stop loss",money(result.bracket?.stopLoss,currency)],["Take profit 1",money(result.bracket?.takeProfit1,currency)],["Projected average cost",money(result.analysis?.projectedAverageCost,currency)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="muted">Hypothetical only. No holding, cash movement or order is created.</p></div>}</Card></section>
 {error&&<p className="form-warning" role="alert">{error}</p>}</main>;
}

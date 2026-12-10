import { useEffect, useState } from "react";
import { analyseOpportunity, loadLoserQueueStatus, runLoserResearchBatch, loadLosers, loadLoserEvaluation, planLoserBasket, type LoserMarket } from "../api/research";
import { Button, Card, EmptyState, SectionHeading, StatusBadge } from "../components/ui";
import "./losers-operations.css";
import "./basket-planner.css";
import "./losers-v2.css";
const money=(v:number|null|undefined,c:string)=>v==null||!Number.isFinite(v)?"N/A":new Intl.NumberFormat("en-MY",{style:"currency",currency:c,maximumFractionDigits:2}).format(v);
export function Opportunities(){
 const [markets,setMarkets]=useState<LoserMarket[]>([]),[busy,setBusy]=useState<"US"|"MY"|null>(null),[v2Busy,setV2Busy]=useState<"US"|"MY"|null>(null),[status,setStatus]=useState(""),[error,setError]=useState("");
 const [usBudget,setUsBudget]=useState("500"),[myBudget,setMyBudget]=useState("500");
 const [ticker,setTicker]=useState(""),[currency,setCurrency]=useState<"USD"|"MYR">("MYR"),[spend,setSpend]=useState("500"),[result,setResult]=useState<Record<string,any>|null>(null);
 const [queueStatus,setQueueStatus]=useState<Record<string,any>|null>(null),[queueError,setQueueError]=useState(""),[evaluation,setEvaluation]=useState<Record<string,any>|null>(null),[evaluationBusy,setEvaluationBusy]=useState(false),[evaluationError,setEvaluationError]=useState("");
 const [basketBudget,setBasketBudget]=useState("500"),[basketCurrency,setBasketCurrency]=useState<"USD"|"MYR">("MYR"),[basketMaxNames,setBasketMaxNames]=useState("3"),[basketCap,setBasketCap]=useState("25"),[basketSelected,setBasketSelected]=useState<string[]>([]),[basketResult,setBasketResult]=useState<Record<string,any>|null>(null),[basketBusy,setBasketBusy]=useState(false),[basketError,setBasketError]=useState("");
 useEffect(()=>{const c=new AbortController();Promise.all([loadLosers("US","0",c.signal),loadLosers("MY","0",c.signal)]).then(rows=>setMarkets(rows.flatMap(r=>r.markets))).catch(e=>{if(!c.signal.aborted)setError(e.message||"Saved lists unavailable")});loadLoserQueueStatus(c.signal).then(setQueueStatus).catch(e=>{if(!c.signal.aborted)setQueueError(e.message||"Queue status unavailable")});return()=>c.abort()},[]);
 function updateMarket(market:"US"|"MY",updated:LoserMarket){setMarkets(rows=>[...rows.filter(x=>x.market!==market),updated].sort((a,b)=>a.market==="US"?-1:1))}
 async function refreshQueueStatus(){
  setQueueError("");
  try{setQueueStatus(await loadLoserQueueStatus());}
  catch(error){setQueueError(error instanceof Error?error.message:"Queue status unavailable.");}
 }
 async function refreshEvaluation(){
  setEvaluationBusy(true);setEvaluationError("");
  try{setEvaluation(await loadLoserEvaluation());}
  catch(error){setEvaluationError(error instanceof Error?error.message:"Live evaluation unavailable.");}
  finally{setEvaluationBusy(false);}
 }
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
    const batch=await runLoserResearchBatch(m,2);batches++;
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
 async function submitBasket(){
  const budget=Number(basketBudget),maxNames=Number(basketMaxNames),perNameCapPct=Number(basketCap);
  const selected=markets.flatMap(market=>(market.candidates??[]).filter(candidate=>basketSelected.includes(market.market+":"+candidate.ticker)).map(candidate=>({market:market.market,ticker:candidate.ticker})));
  if(selected.length>20){setBasketError("Select no more than 20 candidates per basket plan.");return;}
  if(!Number.isFinite(budget)||budget<=0||!Number.isInteger(maxNames)||maxNames<1||maxNames>10||!Number.isFinite(perNameCapPct)||perNameCapPct<=0||perNameCapPct>100){setBasketError("Enter a positive budget, 1–10 maximum names and a per-name cap up to 100%.");return;}
  if(!selected.length){setBasketError("Select at least one V2 candidate_stabilising name.");return;}
  setBasketBusy(true);setBasketError("");setBasketResult(null);
  try{setBasketResult(await planLoserBasket({totalBudget:budget,budgetCurrency:basketCurrency,maxNames,perNameCapPct,tickers:selected}));}
  catch(error){setBasketError(error instanceof Error?error.message:"Basket planning is unavailable.");}
  finally{setBasketBusy(false);}
 }
 async function analyse(){setError("");setResult(null);try{setResult(await analyseOpportunity({ticker:ticker.trim().toUpperCase(),assetType:"equity",currency,volatilityClass:"auto",quantity:null,spend:Number(spend)}))}catch(e){setError(e instanceof Error?e.message:"Analysis failed")}}
 return <main className="dashboard-main research-screen"><div className="dashboard-heading"><div><p className="eyebrow">IDEA DISCOVERY</p><h1>Opportunities</h1><p className="muted">Separate Bursa and US decliner lists. Refresh and V1 assessment are independent per market. The Worker retains liquidity, Yahoo symbol and portfolio-fit rules.</p></div></div>
 <section className="dashboard-section"><SectionHeading eyebrow="01 / Market lists" title="Daily losers" description="Cached lists remain visible until refreshed. A decliner is a research candidate, not a buy signal."/><div className="research-market-grid">{(["US","MY"] as const).map(m=>{const d=markets.find(x=>x.market===m),cc=m==="US"?"USD":"MYR",budget=m==="US"?usBudget:myBudget,setBudget=m==="US"?setUsBudget:setMyBudget;return <Card key={m}><div className="research-actions"><div><h3>{m==="US"?"United States · USD":"Bursa Malaysia · MYR"}</h3><StatusBadge>{d?d.candidates?.length+" shortlisted":"Loading"}</StatusBadge></div><div className="research-market-actions"><Button size="small" variant="secondary" disabled={busy!==null||v2Busy!==null} onClick={()=>refresh(m)}>{busy===m?"Working…":"Refresh "+(m==="US"?"US":"Bursa")+" list + V1"}</Button><Button size="small" variant="secondary" disabled={busy!==null||v2Busy!==null||!d?.candidates?.length} onClick={()=>refreshV2(m)}>{v2Busy===m?"Processing V2…":"Refresh "+(m==="US"?"US":"Bursa")+" V2"}</Button></div></div><label className="research-budget">V1 analysis budget ({cc})<input type="number" min="0.01" step="any" value={budget} onChange={e=>setBudget(e.target.value)}/></label><Button size="small" variant="secondary" disabled={busy!==null||!d?.candidates?.length} onClick={()=>assess(m)}>Run V1 assessment on cached list</Button>{d?.error?<p className="form-warning">{d.error}</p>:<><small className="muted">{d?.source??"Loading saved list"}{d?.fetchedAt?" · "+new Date(d.fetchedAt).toLocaleString("en-MY"):""}{d?.v1AnalysisAt?" · V1 assessed "+new Date(d.v1AnalysisAt).toLocaleString("en-MY"):""}</small>{d?.candidates?.length?<div className="research-candidate-list">{d.candidates.slice(0,12).map(x=><div className="research-candidate" key={x.ticker}><div><strong>{x.ticker}</strong><small>{x.name}</small></div><span>{x.changePercent==null?"N/A":x.changePercent.toFixed(2)+"%"}</span><span className="loser-v1-result">V1 · {x.analysisResult?.status==="success"?String(x.analysisResult.verdict??"Assessed").replaceAll("_"," "):x.analysisResult?.status==="failure"?"Unavailable":x.liquidityStatus??"Not assessed"}</span><span className="loser-v2-result">V2 · {String(x.losersV2?.plan?.losersVerdict??"Not assessed").replaceAll("_"," ")}</span><small>{money(x.tradedValue,cc)}</small></div>)}</div>:<EmptyState title="No saved candidates" description="Refresh this market to fetch its provider list."/>}</>}</Card>})}</div>{status&&<p className="muted" role="status">{status}</p>}</section>

 <section className="dashboard-section">
  <SectionHeading eyebrow="02 / Shared-budget sizing" title="V2 basket planner" description="Select qualified V2 stabilisation candidates. The Worker sizes the entire basket against one shared budget, live portfolio valuation, cash, concentration and stop-risk limits."/>
  <Card>
   <div className="basket-controls">
    <label>Total basket budget<input type="number" min="0.01" step="any" value={basketBudget} onChange={e=>setBasketBudget(e.target.value)}/></label>
    <label>Budget currency<select value={basketCurrency} onChange={e=>setBasketCurrency(e.target.value as "USD"|"MYR")}><option value="MYR">MYR</option><option value="USD">USD</option></select></label>
    <label>Maximum names<input type="number" min="1" max="10" step="1" value={basketMaxNames} onChange={e=>setBasketMaxNames(e.target.value)}/></label>
    <label>Per-name cap (% basket budget)<input type="number" min="0.1" max="100" step="0.1" value={basketCap} onChange={e=>setBasketCap(e.target.value)}/></label>
   </div>
   <div className="basket-candidate-selection">
    <div className="basket-selection-heading"><strong>Qualified V2 candidates</strong><span>{basketSelected.length} selected</span><Button size="small" variant="secondary" onClick={()=>setBasketSelected(markets.flatMap(m=>(m.candidates??[]).filter(c=>c.losersV2?.plan?.losersVerdict==="candidate_stabilising").map(c=>m.market+":"+c.ticker)).slice(0,20))}>Select up to 20 qualified</Button></div>
    {markets.flatMap(m=>(m.candidates??[]).filter(c=>c.losersV2?.plan?.losersVerdict==="candidate_stabilising").map(c=>({market:m.market,candidate:c}))).length
      ? markets.flatMap(m=>(m.candidates??[]).filter(c=>c.losersV2?.plan?.losersVerdict==="candidate_stabilising").map(c=>({market:m.market,candidate:c}))).map(({market,candidate})=>{
        const key=market+":"+candidate.ticker;
        return <label className="basket-candidate" key={key}><input type="checkbox" checked={basketSelected.includes(key)} onChange={e=>setBasketSelected(rows=>e.target.checked?[...rows,key]:rows.filter(x=>x!==key))}/><span><strong>{candidate.ticker}</strong><small>{market==="US"?"US · USD":"Bursa · MYR"} · V2 confirmed stabilisation</small></span></label>;
      })
      : <EmptyState title="No qualified V2 candidates" description="Run the independent V2 refresh for US or Bursa. The planner will not promote watch-only or falling-knife names."/>}
   </div>
   <div className="basket-plan-actions"><Button disabled={basketBusy||!basketSelected.length} onClick={submitBasket}>{basketBusy?"Sizing shared basket…":"Plan shared-budget basket"}</Button></div>
   {basketError?<p className="form-warning" role="alert">{basketError}</p>:null}
   {basketResult?.plan?<div className="basket-plan-result">
    <StatusBadge>{basketResult.plan.status??"Plan returned"}</StatusBadge>
    <h3>{basketResult.plan.namesSelected} of {basketResult.selectedCount} selected names fit</h3>
    <p className="muted">As of {basketResult.asOfDate} · Portfolio evidence {basketResult.portfolioAsOf??"unavailable"} · FX {basketResult.fxAsOf??"unavailable"}</p>
    {basketResult.plan.allocations?.length?<div className="basket-allocation-list">{basketResult.plan.allocations.map((item:any)=><div className="basket-allocation" key={item.ticker}><strong>{item.ticker}</strong><span>{item.quantity} units</span><span>{money(item.cashRequired,item.currency)}</span><small>Projected weight {item.projectedWeightPct?.toFixed?.(2)??"N/A"}% · stop exposure {money(item.stopRiskMyr,"MYR")}</small></div>)}</div>:<p className="muted">No allocation passed the Worker portfolio-fit constraints.</p>}
    {basketResult.plan.excluded?.length?<div className="basket-excluded"><strong>Excluded by portfolio-fit rules</strong>{basketResult.plan.excluded.map((item:any)=><p key={item.ticker}>{item.ticker}: {(item.reasons??[]).join(" ")}</p>)}</div>:null}
    {basketResult.excludedForMissingEvidence?.length?<div className="basket-excluded"><strong>Excluded for missing or stale evidence</strong>{basketResult.excludedForMissingEvidence.map((ticker:string)=><p key={ticker}>{ticker}: current-session trigger, stop or target evidence is incomplete.</p>)}</div>:null}
    {basketResult.plan.cashAfter?<p className="muted">Cash after plan: USD {money(basketResult.plan.cashAfter.USD,"USD")} · MYR {money(basketResult.plan.cashAfter.MYR,"MYR")} · aggregate stop exposure {money(basketResult.plan.aggregateStopExposureMyr,"MYR")}</p>:null}
    <p className="muted">Hypothetical planning only. No holding, cash movement or order is created.</p>
   </div>:null}
  </Card>
 </section>

 <section className="dashboard-section">
  <SectionHeading eyebrow="04 / Research operations" title="V2 queue progress" description="Per-market baseline processing and scheduled background progress. Queue counts are scoped to each market's latest provider session." action={<Button size="small" variant="secondary" onClick={()=>void refreshQueueStatus()}>Refresh queue</Button>}/>
  {queueError?<p className="form-warning" role="alert">{queueError}</p>:null}
  {queueStatus?.status==="ready"?<>
   <div className="research-market-grid">{(["US","MY"] as const).map(m=>{
    const q=queueStatus.markets?.[m];const total=q?.total??0,done=(q?.processed??0)+(q?.rejected??0),progress=total?Math.min(100,done/total*100):0;
    return <Card key={m}><div className="research-actions"><strong>{m==="US"?"United States · USD":"Bursa Malaysia · MYR"}</strong><StatusBadge>{q?.sessionDate??"No session"}</StatusBadge></div>
     <div className="queue-progress-copy"><strong>{done}/{total} assessed</strong><span>{progress.toFixed(0)}%</span></div><progress max="100" value={progress} aria-label={m+" V2 queue progress"}/>
     <div className="queue-progress-stats"><span>Ready {q?.ready??0}</span><span>Pending {q?.pending??0}</span><span>Rejected {q?.rejected??0}</span><span>Deferred {q?.deferred??0}</span><span>Older sessions {q?.olderPending??0}</span></div>
     <small className="muted">Last queue change {q?.lastQueueChangeAt?new Date(q.lastQueueChangeAt).toLocaleString("en-MY"):"Not supplied"}</small>
    </Card>;
   })}</div>
   <Card><div className="queue-progress-copy"><strong>Background worker</strong><StatusBadge tone={queueStatus.heartbeat?.status==="error"?"caution":queueStatus.heartbeat?.status==="running"?"info":"neutral"}>{queueStatus.heartbeat?.status??"No heartbeat"}</StatusBadge></div>
    <p className="muted">Last started {queueStatus.heartbeat?.startedAt?new Date(queueStatus.heartbeat.startedAt).toLocaleString("en-MY"):"Not supplied"} · Last completed {queueStatus.heartbeat?.completedAt?new Date(queueStatus.heartbeat.completedAt).toLocaleString("en-MY"):"Not supplied"}</p>
    <p className="muted">{queueStatus.note}</p>
   </Card>
  </>:<Card><EmptyState title="Queue status unavailable" description="The saved candidate lists remain available. Queue diagnostics could not be retrieved."/></Card>}
 </section>
 <section className="dashboard-section">
  <SectionHeading eyebrow="05 / Outcome measurement" title="Daily Losers evaluation history" description="Live journal outcomes only. This is not a backtest or a guarantee of future performance." action={<Button size="small" variant="secondary" disabled={evaluationBusy} onClick={()=>refreshEvaluation()}>{evaluationBusy?"Loading…":"Load evaluation"}</Button>}/>
  {evaluationError?<p className="form-warning" role="alert">{evaluationError}</p>:null}
  {evaluation?<Card><div className="evaluation-summary"><StatusBadge>{evaluation.status??"Evaluation"}</StatusBadge><span>{evaluation.rowsRead??0} outcome rows · Minimum sample {evaluation.minimumSample??30}</span></div>
   {evaluation.buckets?.length?<div className="risk-quality-table-wrap"><table className="activity-table"><thead><tr><th>Market</th><th>Horizon</th><th>V2 verdict</th><th>Sample</th><th>Mean excess</th><th>Hit rate</th><th>Stop hit</th></tr></thead><tbody>
    {evaluation.buckets.map((bucket:any,index:number)=><tr key={index}><td>{bucket.market}</td><td>{bucket.horizonDays} sessions</td><td>{String(bucket.verdict).replaceAll("_"," ")}</td><td>{bucket.n}</td><td>{bucket.status==="ready"&&bucket.meanExcessPct!=null?bucket.meanExcessPct.toFixed(2)+"%":"Insufficient sample"}</td><td>{bucket.status==="ready"&&bucket.hitRatePct!=null?bucket.hitRatePct.toFixed(2)+"%":"Unavailable"}</td><td>{bucket.status==="ready"&&bucket.stopHitRatePct!=null?bucket.stopHitRatePct.toFixed(2)+"%":"Unavailable"}</td></tr>)}
   </tbody></table></div>:<EmptyState title="No completed outcome cohorts" description="No completed benchmark outcomes are available yet."/>}
   <p className="muted">{evaluation.note}</p>
  </Card>:<Card><EmptyState title="Evaluation not loaded" description="Load the live journal evaluation to review outcome cohorts and sample sizes."/></Card>}
 </section>
 <section className="dashboard-section">
  <SectionHeading eyebrow="06 / Watch and trigger states" title="V2 monitoring candidates" description="These are saved assessment states from the current provider lists, not a separate order list or a claim of a persistent user watchlist."/>
  <Card>
   {markets.flatMap(m=>(m.candidates??[]).filter(c=>["watch_trigger_pending","watch_only"].includes(c.losersV2?.plan?.losersVerdict??"")).map(c=>({market:m.market,candidate:c}))).length?
    markets.flatMap(m=>(m.candidates??[]).filter(c=>["watch_trigger_pending","watch_only"].includes(c.losersV2?.plan?.losersVerdict??"")).map(c=>({market:m.market,candidate:c}))).map(({market,candidate})=><div className="v2-watch-row" key={market+":"+candidate.ticker}><div><strong>{candidate.ticker}</strong><small>{market==="US"?"US":"Bursa"} · {candidate.losersV2?.trend?.trendContext??"Trend context unavailable"}</small></div><StatusBadge>{String(candidate.losersV2?.plan?.losersVerdict).replaceAll("_"," ")}</StatusBadge><span>{(candidate.losersV2?.plan?.reasons??[]).join(" ")||"No additional reason supplied."}</span></div>)
    :<EmptyState title="No saved watch or trigger-pending candidates" description="Run V2 assessment to refresh these monitoring states."/>}
  </Card>
 </section>


 <section className="dashboard-section"><SectionHeading eyebrow="03 / Potential buy analysis" title="Analyse a ticker" description="The Worker resolves Bursa Yahoo symbols and calculates fees, combined USD + MYR buying power, portfolio fit and hypothetical risk levels."/><Card><div className="research-form"><label>Ticker<input value={ticker} onChange={e=>setTicker(e.target.value)} placeholder="e.g. 0480"/></label><label>Currency<select value={currency} onChange={e=>setCurrency(e.target.value as "USD"|"MYR")}><option value="MYR">MYR · Bursa</option><option value="USD">USD · US</option></select></label><label>Budget ({currency})<input type="number" min="0.01" step="any" value={spend} onChange={e=>setSpend(e.target.value)}/></label><Button disabled={!ticker.trim()||!(Number(spend)>0)} onClick={analyse}>Analyse opportunity</Button></div>{result&&<div className="research-result"><StatusBadge>{String(result.analysis?.verdict??"Unavailable").replaceAll("_"," ")}</StatusBadge><h3>{result.name??ticker} · {result.ticker}</h3><p className="muted">{result.yahooSymbol} · {result.asOf} · {result.freshness?.status}</p><dl className="dashboard-definition-list">{[["Combined buying power",result.cash?.complete?money(result.cash.available,currency):"Unverified"],["Estimated spend",money(result.analysis?.estimatedSpend,currency)],["Estimated quantity",result.analysis?.estimatedQuantity??"N/A"],["Stop loss",money(result.bracket?.stopLoss,currency)],["Take profit 1",money(result.bracket?.takeProfit1,currency)],["Projected average cost",money(result.analysis?.projectedAverageCost,currency)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="muted">Hypothetical only. No holding, cash movement or order is created.</p></div>}</Card></section>
 {error&&<p className="form-warning" role="alert">{error}</p>}</main>;
}

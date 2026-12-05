const form=document.getElementById("simulation-form"),button=document.getElementById("run"),statusNode=document.getElementById("status"),results=document.getElementById("results");
const money=(v,c)=>new Intl.NumberFormat("en-US",{style:"currency",currency:c,maximumFractionDigits:4}).format(v);
const pct=v=>(v>=0?"+":"")+v.toFixed(2)+"%";
const metric=(label,value,cls="")=>'<div class="metric"><span>'+label+'</span><strong class="'+cls+'">'+value+'</strong></div>';
const score=v=>v===null?"Unavailable":(v>=0?"+":"")+v.toFixed(3);
const postureLabel={bullish_bias:"Bullish bias",constructive:"Constructive",mixed:"Mixed",weak:"Weak",bearish_bias:"Bearish bias",insufficient_data:"Insufficient data"};
const safe=v=>String(v??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
function renderTechnicalTimeline(timeline,currency){
 const rows=timeline.snapshots||[],latest=rows[rows.length-1];
 if(!rows.length)return '<div class="limitations">No technical snapshots were available for the selected period.</div>';
 const tableRows=rows.map(row=>'<tr><td>'+safe(row.asOfDate)+'</td><td>'+safe(row.regime)+(row.regimeConfirmed?"":" · provisional")+'</td><td>'+safe(postureLabel[row.posture]||row.posture)+'</td><td>'+score(row.technicalScore)+'</td><td>'+Math.round(row.coverage*100)+'%</td><td>'+(row.rsi14===null?"—":row.rsi14.toFixed(1))+'</td><td>'+(row.adx14===null?"—":row.adx14.toFixed(1))+'</td><td>'+(row.sma60===null?"—":money(row.sma60,currency))+'</td></tr>').join("");
 return '<section class="technical"><div class="technical-head"><div><h2>Historical technical replay</h2><p class="hint">'+timeline.evaluatedSessions+' daily snapshots (entry-date close + subsequent sessions) · '+safe(timeline.firstEvaluatedDate)+' to '+safe(timeline.lastEvaluatedDate)+'</p></div><span class="pill">Point-in-time</span></div>'+
 '<div class="metrics">'+metric("Latest regime",safe(latest.regime))+metric("Latest technical posture",safe(postureLabel[latest.posture]||latest.posture))+metric("Partial technical score",score(latest.technicalScore))+metric("Feature coverage",Math.round(latest.coverage*100)+"%")+metric("RSI (14)",latest.rsi14===null?"Unavailable":latest.rsi14.toFixed(1))+metric("ADX (14)",latest.adx14===null?"Unavailable":latest.adx14.toFixed(1))+'</div>'+
 '<details class="timeline-details"><summary>Show daily technical history</summary><div class="table-scroll"><table><thead><tr><th>Date</th><th>Regime</th><th>Posture</th><th>Score</th><th>Coverage</th><th>RSI</th><th>ADX</th><th>SMA60</th></tr></thead><tbody>'+tableRows+'</tbody></table></div></details>'+
 '<div class="limitations"><strong>Read this correctly</strong><ul>'+timeline.notes.map(note=>'<li>'+safe(note)+'</li>').join("")+'</ul></div></section>';
}
function renderResearch(replay){
 if(!replay)return "";
 const groupLabel=group=>group.basis==="legacy_technical_signal"?"Legacy technical signal · "+group.bucket:"V2 research score · "+group.bucket;
 const value=v=>v===null?"Withheld":pct(v);
 const groups=(replay.groups||[]).map(group=>{
  const rows=(group.horizons||[]).map(row=>'<tr><td>'+row.horizonDays+' sessions</td><td>'+row.sampleCount+'</td><td>'+safe(row.status.replace(/_/g," "))+'</td><td>'+value(row.averageForwardReturnPct)+'</td><td>'+value(row.averageMaePct)+'</td><td>'+value(row.averageMfePct)+'</td></tr>').join("");
  return '<details class="research-group"><summary>'+safe(groupLabel(group))+'</summary><div class="table-scroll"><table><thead><tr><th>Horizon</th><th>Samples</th><th>Status</th><th>Avg return</th><th>Avg MAE</th><th>Avg MFE</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>';
 }).join("");
 return '<section class="research"><div class="technical-head"><div><h2>Historical signal outcome research</h2><p class="hint">'+replay.snapshotsEvaluated+' point-in-time dates · '+replay.legacySignalSnapshots+' legacy signals · '+replay.v2ScoreSnapshots+' V2 scores</p></div><span class="pill">Research only</span></div><div class="limitations"><strong>How to read this</strong><p>Average outcomes appear only when a bucket has at least '+replay.minimumSampleCount+' completed observations. “Withheld” means the minimum has not been reached.</p><ul>'+(replay.notes||[]).map(note=>'<li>'+safe(note)+'</li>').join("")+'</ul></div>'+groups+'</section>';
}
form.addEventListener("submit",async event=>{event.preventDefault();button.disabled=true;statusNode.className="status";statusNode.textContent="Loading historical prices and rebuilding point-in-time technical snapshots…";results.hidden=true;
try{const payload={market:document.getElementById("market").value,ticker:document.getElementById("ticker").value.trim(),entryDate:document.getElementById("entry-date").value,exitDate:document.getElementById("exit-date").value,quantity:Number(document.getElementById("quantity").value)};
const response=await fetch("/api/simulations/historical",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||"Simulation failed.");
const c=data.currency,ret=data.returnPct,pl=data.profitLoss;
statusNode.textContent="Historical prices: "+data.historyRange.from+" to "+data.historyRange.to+" · "+data.source;
results.innerHTML='<div class="result-head"><div><h2>'+safe(data.ticker)+' · '+safe(data.market)+'</h2><div class="hint">'+safe(data.entryDate)+' → '+safe(data.exitDate)+' · '+data.tradingSessions+' close-to-close trading intervals (entry close excluded from interval count)</div></div><div class="return '+(ret>=0?"positive":"negative")+'">'+pct(ret)+'</div></div><div class="metrics">'+metric("Entry close",money(data.entryPrice,c))+metric("Exit close",money(data.exitPrice,c))+metric("Hypothetical capital",money(data.investedValue,c))+metric("Ending value",money(data.endingValue,c))+metric("Profit / loss",money(pl,c),(pl>=0?"positive":"negative"))+metric("Maximum favourable excursion",pct(data.maxFavourableExcursionPct),"positive")+metric("Maximum adverse excursion",pct(data.maxAdverseExcursionPct),"negative")+metric("Peak-to-trough drawdown",pct(data.maxPeakToTroughDrawdownPct),"negative")+metric("Highest post-entry daily high",money(data.highestPrice,c))+metric("Lowest post-entry daily low",money(data.lowestPrice,c))+metric("Peak date",safe(data.peakDate))+metric("Drawdown trough date",safe(data.troughDate))+'</div>'+renderTechnicalTimeline(data.technicalTimeline,c)+renderResearch(data.researchReplay)+'<div class="limitations"><strong>Price simulation limitations</strong><ul>'+data.limitations.map(x=>"<li>"+safe(x)+"</li>").join("")+'</ul></div>';
results.hidden=false;
}catch(error){statusNode.className="status error";statusNode.textContent=error.message||"Simulation unavailable.";}finally{button.disabled=false;}});


const universeForm=document.getElementById("universe-form"),universeButton=document.getElementById("universe-run"),universeStatus=document.getElementById("universe-status"),universeResults=document.getElementById("universe-results");
function renderUniverseResearch(data){
 const label=group=>group.basis==="legacy_technical_signal"?"Legacy technical signal · "+group.bucket:"V2 research score · "+group.bucket;
 const value=v=>v===null?"Withheld":pct(v);
 const groups=(data.groups||[]).map(group=>{
  const rows=(group.horizons||[]).map(row=>'<tr><td>'+row.horizonDays+' sessions</td><td>'+row.completedObservations+'</td><td>'+row.pendingObservations+'</td><td>'+row.distinctTickerCount+'</td><td>'+row.distinctDateCount+'</td><td>'+pct(row.totalForwardReturnPct)+'</td><td>'+pct(row.totalMaePct)+'</td><td>'+pct(row.totalMfePct)+'</td><td>'+safe(row.status.replace(/_/g," "))+'</td><td>'+value(row.averageForwardReturnPct)+'</td><td>'+value(row.averageMaePct)+'</td><td>'+value(row.averageMfePct)+'</td></tr>').join("");
  return '<details class="research-group"><summary>'+safe(label(group))+'</summary><div class="table-scroll"><table><thead><tr><th>Horizon</th><th>Completed</th><th>Pending</th><th>Tickers</th><th>Dates</th><th>Sum return*</th><th>Sum MAE*</th><th>Sum MFE*</th><th>Average gate</th><th>Avg return</th><th>Avg MAE</th><th>Avg MFE</th></tr></thead><tbody>'+rows+'</tbody></table></div><p class="hint">*Raw sums of observation percentages, not portfolio returns. Averages are withheld until the 30-observation minimum is met.</p></details>';
 }).join("");
 const tickers=(data.tickers||[]).map(row=>'<tr><td>'+safe(row.ticker)+'</td><td>'+safe(row.yahooSymbol||"—")+'</td><td>'+safe(row.status.replace(/_/g," "))+'</td><td>'+row.snapshotsEvaluated+'</td><td>'+row.legacySignalSnapshots+'</td><td>'+row.v2ScoreSnapshots+'</td></tr>').join("");
 return '<section class="research"><div class="technical-head"><div><h2>Pooled historical signal research</h2><p class="hint">'+data.successfulTickerCount+' of '+data.requestedTickerCount+' tickers · '+data.totalSnapshotsEvaluated+' sampled ticker-dates · '+data.fromDate+' to '+data.toDate+'</p></div><span class="pill">'+safe(data.status.toUpperCase())+' · RESEARCH ONLY</span></div>'+
 '<div class="metrics">'+metric("Tickers loaded",data.successfulTickerCount+" / "+data.requestedTickerCount)+metric("Failed tickers",data.failedTickerCount)+metric("Legacy signal dates",data.legacySignalSnapshots)+metric("V2 score dates",data.v2ScoreSnapshots)+'</div>'+
 '<div class="limitations"><strong>Sampling method</strong><p>One point-in-time snapshot every '+data.samplingIntervalSessions+' trading sessions per ticker. Forward outcome windows use the next 5, 20 and 60 available trading sessions.</p><p>Completed means the full forward window exists. Pending means the sampled date does not yet have enough later candles. Ticker and date counts describe completed observations in that bucket and horizon.</p><p>Average metrics are shown only after at least '+data.minimumSampleCount+' pooled completed observations in a bucket and horizon. Raw sums remain visible for diagnostics only and must not be read as portfolio performance.</p><ul>'+(data.notes||[]).map(note=>'<li>'+safe(note)+'</li>').join("")+'</ul></div>'+
 '<h3 class="research-subhead">Pooled results across tickers</h3>'+groups+
 '<h3 class="research-subhead">Ticker coverage</h3><div class="table-scroll coverage-table"><table><thead><tr><th>Ticker</th><th>Yahoo symbol</th><th>Status</th><th>Dates</th><th>Legacy</th><th>V2</th></tr></thead><tbody>'+tickers+'</tbody></table></div></section>';
}
universeForm.addEventListener("submit",async event=>{
 event.preventDefault();universeButton.disabled=true;universeStatus.className="status";universeStatus.textContent="Loading ticker histories and replaying point-in-time signals…";universeResults.hidden=true;
 try{
  const raw=document.getElementById("universe-tickers").value;
  const tickers=[...new Set(raw.split(/[\s,;]+/).map(value=>value.trim().toUpperCase()).filter(Boolean))];
  const payload={market:document.getElementById("universe-market").value,tickers,fromDate:document.getElementById("universe-from").value,toDate:document.getElementById("universe-to").value};
  const response=await fetch("/api/research/historical-universe",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(payload)});
  const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||"Multi-ticker research failed.");
  universeStatus.textContent="Research completed: "+data.successfulTickerCount+" tickers loaded, "+data.failedTickerCount+" unavailable.";
  universeResults.innerHTML=renderUniverseResearch(data);universeResults.hidden=false;
 }catch(error){universeStatus.className="status error";universeStatus.textContent=error.message||"Multi-ticker research unavailable.";}
 finally{universeButton.disabled=false;}
});

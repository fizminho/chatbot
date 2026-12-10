import { useEffect, useState } from "react";
import type { DashboardResponse } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";\nimport "./risk-evidence.css";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: DashboardResponse };
const pct = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? "Unavailable" : value.toFixed(2) + "%";
const num = (value: number | null | undefined, digits = 2) => value == null || !Number.isFinite(value) ? "Unavailable" : value.toFixed(digits);
const money = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value) ? "Unavailable" : new Intl.NumberFormat("en-MY",{style:"currency",currency,maximumFractionDigits:2}).format(value);

export function RiskEvidenceWorkspace({ onOpenPosition }: { onOpenPosition: (ticker: string) => void }) {
  const [state,setState] = useState<State>({status:"loading"});
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    const controller=new AbortController(); setState({status:"loading"});
    loadDashboard(controller.signal).then(data=>setState({status:"ready",data})).catch(error=>{
      if(!controller.signal.aborted)setState({status:"error",message:error instanceof Error?error.message:"Portfolio evidence could not be loaded."});
    });
    return ()=>controller.abort();
  },[refresh]);
  if(state.status==="loading")return <main className="dashboard-main"><Card><p className="dashboard-feedback" role="status">Loading risk and data-quality evidence…</p></Card></main>;
  if(state.status==="error")return <main className="dashboard-main"><Card><EmptyState title="Evidence unavailable" description={state.message} action={<Button onClick={()=>setRefresh(v=>v+1)}>Retry</Button>}/></Card></main>;
  const {report,fx}=state.data;
  const risk=report.portfolioRiskV2;
  const combinedReady=report.combinedPortfolio.valuationComplete&&report.combinedPortfolio.totalValueMyr!==null;
  const sourceLabel=(source:string)=>source==="yahoo"?"Yahoo Finance":source==="cache"?"Cached quote":source==="manual"?"Manual NAV":"Unavailable";
  return <main className="dashboard-main risk-evidence-workspace">
    <div className="dashboard-heading"><div><p className="eyebrow">PORTFOLIO / EVIDENCE</p><h1>Risk & data quality</h1><p className="muted">Separate market-data completeness from portfolio risk. Missing evidence is never treated as zero risk.</p></div><Button variant="secondary" size="small" onClick={()=>setRefresh(v=>v+1)}>Refresh</Button></div>
    <section className="dashboard-section">
      <SectionHeading eyebrow="01 / Evidence completeness" title="Portfolio data quality" description="Quote source, freshness, pricing coverage and bracket coverage from the current Worker report."/>
      <div className="dashboard-metrics">
        <MetricCard label="Priced positions" value={report.completeness.pricedPositions+"/"+report.completeness.positionCount} detail={report.completeness.unpricedPositions+" unpriced"}/>
        <MetricCard label="Dated Yahoo quotes" value={String(report.completeness.datedYahooPositions)} detail="Positions with dated Yahoo market data"/>
        <MetricCard label="Stale quotes" value={String(report.freshness.staleTickers.length)} detail={report.freshness.staleTickers.join(", ")||"None reported"}/>
        <MetricCard label="Undated quotes" value={String(report.freshness.undatedTickers.length)} detail={report.freshness.undatedTickers.join(", ")||"None reported"}/>
        <MetricCard label="Missing brackets" value={String(report.completeness.positionsWithoutBrackets.length)} detail={report.completeness.positionsWithoutBrackets.join(", ")||"None reported"}/>
        <MetricCard label="USD/MYR FX" value={fx?num(fx.rate,4):"Unavailable"} detail={fx?fx.asOf+" · "+fx.source:"Combined USD/MYR claims withheld"}/>
      </div>
      <Card><div className="risk-quality-table-wrap"><table className="activity-table"><thead><tr><th>Holding</th><th>Source</th><th>Quote date</th><th>Freshness</th><th>Evidence</th><th>Bracket</th><th></th></tr></thead><tbody>
        {report.positions.map(position=><tr key={position.portfolio.ticker}><td><strong>{position.portfolio.ticker}</strong><small>{position.name}</small></td><td>{sourceLabel(position.source)}</td><td>{position.asOf??"Undated"}</td><td><StatusBadge tone={position.freshness.status==="fresh"?"positive":position.freshness.status==="stale"?"caution":"neutral"}>{position.freshness.status}</StatusBadge></td><td>{position.evidence.score}/100 · {position.evidence.confidence}</td><td>{position.bracket.status.replaceAll("_"," ")}</td><td><Button size="small" variant="secondary" onClick={()=>onOpenPosition(position.portfolio.ticker)}>Open</Button></td></tr>)}
      </tbody></table></div></Card>
    </section>
    <section className="dashboard-section">
      <SectionHeading eyebrow="02 / Historical portfolio risk" title="Risk model coverage" description="Historical MYR-denominated daily returns. These are backward-looking measurements, not forecasts." action={<StatusBadge tone={risk?.status==="ready"?"positive":"caution"}>{risk?.status??"Not supplied"}</StatusBadge>}/>
      {risk?.status==="ready"?<>
        <div className="dashboard-metrics">
          <MetricCard label="Annualised volatility" value={pct(risk.portfolioVolatilityAnnualizedPct)} detail={risk.observations+" aligned observations"}/>
          <MetricCard label="Historical VaR 95% · 1 day" value={pct(risk.historicalVaR95OneDayPct)} detail="Historical tail estimate"/>
          <MetricCard label="Historical ES 95% · 1 day" value={pct(risk.historicalES95OneDayPct)} detail="Average loss in historical tail"/>
          <MetricCard label="Maximum drawdown" value={pct(risk.maxDrawdownPct)} detail={"Current drawdown "+pct(risk.currentDrawdownPct)}/>
          <MetricCard label="Effective bets · value" value={num(risk.effectiveBetsValueWeighted)} detail="Diversification proxy"/>
          <MetricCard label="Effective bets · risk" value={num(risk.effectiveBetsRiskWeighted)} detail="Risk-contribution proxy"/>
        </div>
        <Card><h3>Stress and currency exposure</h3><div className="risk-evidence-grid">
          <div><span>USD exposure / NAV</span><strong>{pct(risk.usdExposurePctNav)}</strong></div>
          <div><span>USD/MYR +5% shock</span><strong>{pct(risk.usdFxUp5PctNavImpact)}</strong></div>
          <div><span>USD/MYR -5% shock</span><strong>{pct(risk.usdFxDown5PctNavImpact)}</strong></div>
          <div><span>Market -10% scenario</span><strong>{pct(risk.marketDown10PctStressNavImpact)}</strong></div>
        </div><p className="muted">{risk.notes.join(" ")}</p></Card>
      </>:<Card><EmptyState title={"Historical risk: "+(risk?.status??"not available")} description={(risk?.notes??["The Worker did not include historical risk analytics."]).join(" ")}/>{risk?.incompleteTickers?.length?<p className="risk-incomplete">Insufficient or incomplete history: {risk.incompleteTickers.join(", ")}</p>:null}</Card>}
    </section>
    <section className="dashboard-section">
      <SectionHeading eyebrow="03 / Concentration and correlation" title="Portfolio concentration" description="Combined exposure uses the Worker MYR valuation. Correlation is shown only when sufficient overlapping return history exists."/>
      {combinedReady&&report.combinedConcentration.length?<Card><div className="risk-quality-table-wrap"><table className="activity-table"><thead><tr><th>Holding</th><th>Currency</th><th>Weight</th><th>Risk contribution</th><th>Annual volatility</th><th></th></tr></thead><tbody>
        {report.combinedConcentration.map(item=>{const metric=risk?.positions.find(p=>p.ticker===item.ticker);return <tr key={item.ticker}><td>{item.ticker}</td><td>{item.currency}</td><td>{pct(item.weightPct)}</td><td>{pct(metric?.shareOfPortfolioRiskPct)}</td><td>{pct(metric?.annualizedVolatilityPct)}</td><td><Button size="small" variant="secondary" onClick={()=>onOpenPosition(item.ticker)}>Open</Button></td></tr>})}
      </tbody></table></div></Card>:<Card><EmptyState title="Combined concentration unavailable" description="Complete portfolio valuation and validated FX are required for combined MYR concentration."/></Card>}
      {risk?.status==="ready"&&risk.correlations.length?<Card><h3>Pairwise correlation</h3><div className="risk-quality-table-wrap"><table className="activity-table"><thead><tr><th>Holding A</th><th>Holding B</th><th>Correlation</th><th>Overlap</th><th>Clustered</th></tr></thead><tbody>
        {risk.correlations.filter(row=>row.tickerA!==row.tickerB).map(row=><tr key={row.tickerA+"-"+row.tickerB}><td>{row.tickerA}</td><td>{row.tickerB}</td><td>{num(row.correlation,3)}</td><td>{row.overlapDays} days</td><td>{row.clustered?"Yes":"No"}</td></tr>)}
      </tbody></table></div></Card>:<Card><EmptyState title="Correlation unavailable" description="Correlation requires at least 40 sufficiently overlapping daily return observations. Unavailable pairs are not assumed uncorrelated."/></Card>}
      {risk?.clusters?.length?<Card><h3>Risk clusters</h3>{risk.clusters.map(cluster=><div className="risk-cluster-row" key={cluster.id}><strong>{cluster.tickers.join(" · ")}</strong><span>Exposure {pct(cluster.exposurePctNav)} · stop exposure {pct(cluster.stopExposurePctNav)}</span><StatusBadge tone={cluster.overStopExposureCap?"caution":"neutral"}>{cluster.overStopExposureCap?"Stop exposure cap exceeded":"Within stop exposure cap"}</StatusBadge></div>)}</Card>:null}
    </section>
    <section className="dashboard-section">
      <SectionHeading eyebrow="04 / Stop-risk scenarios" title="Native-currency stop exposure" description="Cost-basis-to-reference-stop scenarios, not guaranteed losses. Currency sleeves are not added together."/>
      {report.risk.length?<div className="risk-currency-grid">{report.risk.map(row=><Card key={row.currency}><div className="risk-cluster-row"><h3>{row.currency}</h3><StatusBadge tone={row.incompleteTickers.length?"caution":"positive"}>{row.coveredPositions}/{row.eligiblePositions} covered</StatusBadge></div>
        <div className="risk-evidence-grid"><div><span>Gross loss at stops</span><strong>{money(row.grossLoss,row.currency)}</strong></div><div><span>Gain offset</span><strong>{money(row.gainOffset,row.currency)}</strong></div><div><span>Net P/L at stops</span><strong>{money(row.netPnlAtStops,row.currency)}</strong></div><div><span>Worst-case loss %</span><strong>{pct(row.worstCaseLossPct)}</strong></div></div>
        {row.incompleteTickers.length?<p className="risk-incomplete">Missing stop coverage: {row.incompleteTickers.join(", ")}</p>:null}
      </Card>)}</div>:<Card><EmptyState title="No stop-risk scenarios" description="No native-currency stop scenarios were returned."/></Card>}
    </section>
  </main>;
}

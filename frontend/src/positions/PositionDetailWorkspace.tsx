import { useEffect, useMemo, useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { ActivityResponse, DashboardResponse, HoldingAnalysisRecord } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { createHoldingAnalysis, loadHoldingAnalyses, loadPositionChart, loadPositionNews, type PositionChartResponse } from "../api/research";
import { loadActivity } from "../api/activity";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";
import "./position-detail.css";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; position: ComputedReportPosition; generatedAt: string };
type ChartState = { status: "idle" | "loading" } | { status: "error"; message: string } | { status: "ready"; data: PositionChartResponse };
type Range = "1M" | "3M" | "6M" | "1Y" | "ALL";
type HistoryState = { status: "loading" | "error" | "ready"; data?: ActivityResponse; message?: string };
type ResearchState = { status: "loading" | "error" | "ready"; analyses: HoldingAnalysisRecord[]; news: any; message?: string };
const money = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value)
  ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 3 }).format(value);
const quantity = (value: number) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);
const dateLabel = (value: string) => new Date(value).toLocaleDateString("en-MY", { year: "numeric", month: "short", day: "numeric" });

export function PositionDetailWorkspace({ ticker, onBack, onOpenAnalyser }: {
  ticker: string;
  onBack: () => void;
  onOpenAnalyser: () => void;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [chartState, setChartState] = useState<ChartState>({ status: "idle" });
  const [range, setRange] = useState<Range>("6M");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<HistoryState>({ status: "loading" });
  const [research, setResearch] = useState<ResearchState>({ status: "loading", analyses: [], news: null });
  const [researchBusy, setResearchBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    loadDashboard(controller.signal).then((data: DashboardResponse) => {
      const position = data.report.positions.find(item => item.portfolio.ticker === ticker);
      if (!position) setState({ status: "error", message: "This holding is no longer in the current portfolio. Refresh the portfolio and select it again." });
      else setState({ status: "ready", position, generatedAt: data.generatedAt });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ status: "error", message: error instanceof Error ? error.message : "Position detail could not be loaded." });
    });
    return () => controller.abort();
  }, [ticker, refresh]);

  useEffect(() => {
    if (state.status !== "ready" || state.position.assetType === "mmf") {
      setChartState({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setChartState({ status: "loading" });
    setSelectedIndex(null);
    loadPositionChart(ticker, controller.signal).then(data => {
      if (!controller.signal.aborted) setChartState({ status: "ready", data });
    }).catch(error => {
      if (!controller.signal.aborted) setChartState({ status: "error", message: error instanceof Error ? error.message : "Position chart is unavailable." });
    });
    return () => controller.abort();
  }, [ticker, state.status === "ready" ? state.position.assetType : "pending", refresh]);

  useEffect(() => {
    const controller = new AbortController();
    setHistory({ status: "loading" });
    loadActivity(ticker, controller.signal).then(data => {
      if (!controller.signal.aborted) setHistory({ status: "ready", data });
    }).catch(error => {
      if (!controller.signal.aborted) setHistory({ status: "error", message: error instanceof Error ? error.message : "Position history is unavailable." });
    });
    setResearch({ status: "loading", analyses: [], news: null });
    Promise.all([loadHoldingAnalyses(ticker, controller.signal), loadPositionNews(ticker, false, controller.signal)])
      .then(([analysisData, news]) => {
        if (!controller.signal.aborted) setResearch({ status: "ready", analyses: analysisData.analyses, news });
      }).catch(error => {
        if (!controller.signal.aborted) setResearch({ status: "error", analyses: [], news: null, message: error instanceof Error ? error.message : "Saved research is unavailable." });
      });
    return () => controller.abort();
  }, [ticker, refresh]);

  async function refreshPositionNews() {
    setResearchBusy(true);
    try {
      const news = await loadPositionNews(ticker, true);
      setResearch(current => ({ ...current, status: "ready", news }));
    } catch (error) {
      setResearch(current => ({ ...current, message: error instanceof Error ? error.message : "News refresh failed." }));
    } finally {
      setResearchBusy(false);
    }
  }

  async function runHoldingReview() {
    setResearchBusy(true);
    try {
      const analysis = await createHoldingAnalysis(ticker);
      const news = await loadPositionNews(ticker);
      setResearch(current => ({ ...current, status: "ready", news, analyses: [analysis, ...current.analyses.filter(item => item.id !== analysis.id)] }));
    } catch (error) {
      setResearch(current => ({ ...current, message: error instanceof Error ? error.message : "AI review failed." }));
    } finally {
      setResearchBusy(false);
    }
  }

  const safeNewsUrl = (value: string) => {
    try { const url = new URL(value); return url.protocol === "https:" ? url.toString() : undefined; }
    catch { return undefined; }
  };

  const visibleCandles = useMemo(() => {
    if (chartState.status !== "ready") return [];
    const candles = chartState.data.candles;
    if (range === "ALL" || !candles.length) return candles;
    const days = range === "1M" ? 31 : range === "3M" ? 93 : range === "6M" ? 186 : 366;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return candles.filter(candle => candle.timestamp * 1000 >= cutoff);
  }, [chartState, range]);

  const selectedCandle = selectedIndex === null ? null : visibleCandles[selectedIndex] ?? null;
  const chartLevels = chartState.status === "ready" ? chartState.data.levels : null;
  const trailingStop = state.status === "ready" ? state.position.trailing?.effectiveStop ?? null : null;
  const chartGeometry = useMemo(() => {
    if (!visibleCandles.length) return null;
    const levelValues = chartLevels ? [chartLevels.averageCost, chartLevels.latestClose, chartLevels.stopLoss, chartLevels.takeProfit1, chartLevels.takeProfit2, trailingStop].filter((value): value is number => value !== null && Number.isFinite(value) && value > 0) : [];
    const values = [...visibleCandles.flatMap(candle => [candle.high, candle.low, candle.close]), ...levelValues];
    const min = Math.min(...values), max = Math.max(...values);
    const padding = Math.max((max - min) * 0.08, Math.abs(max) * 0.002, 0.000001);
    const low = min - padding, high = max + padding, span = high - low;
    const x = (index: number) => visibleCandles.length === 1 ? 500 : 24 + index * 952 / (visibleCandles.length - 1);
    const y = (value: number) => 224 - ((value - low) / span) * 200;
    return { x, y, path: visibleCandles.map((candle, index) => (index ? "L" : "M") + x(index).toFixed(2) + "," + y(candle.close).toFixed(2)).join(" "), low, high };
  }, [visibleCandles, chartLevels, trailingStop]);

  return <main className="dashboard-main position-detail-screen">
    <div className="dashboard-heading">
      <div><p className="eyebrow">PORTFOLIO / POSITION</p><h1>Position detail</h1><p className="muted">Accounting, market history, technical levels and management evidence.</p></div>
      <div className="position-detail-actions"><Button variant="secondary" size="small" onClick={onBack}>Back to portfolio</Button><Button variant="secondary" size="small" onClick={() => setRefresh(value => value + 1)}>Refresh</Button></div>
    </div>
    {state.status === "loading" ? <Card><p className="dashboard-feedback" role="status">Loading position…</p></Card> : null}
    {state.status === "error" ? <Card><EmptyState title="Position unavailable" description={state.message} action={<Button onClick={onBack}>Return to portfolio</Button>} /></Card> : null}
    {state.status === "ready" ? (() => {
      const { position } = state;
      const p = position.portfolio;
      const tone = position.freshness.status === "fresh" ? "positive" : position.freshness.status === "stale" ? "caution" : "neutral";
      const chart = chartState.status === "ready" ? chartState.data : null;
      const exitPlan = position.exitPlan ?? null;
      const exitProjection = exitPlan?.projection ?? null;
      const pct = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? "Unavailable" : value.toFixed(1) + "%";
      const exitPnl = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? "Unavailable" : (value > 0 ? "+" : "") + money(value, p.currency);
      return <>
        <section className="dashboard-section">
          <SectionHeading eyebrow="01 / Position identity" title={position.name} description={p.ticker + " · " + p.currency + " · " + position.assetType.toUpperCase()} action={<div className="position-status-stack"><StatusBadge tone={position.management.status === "stop_breached" || position.management.status === "review_risk" ? "negative" : position.management.status === "stop_watch" || position.management.status === "limited_history" || position.management.status === "ipo_early_stage" || position.management.status === "insufficient_data" ? "caution" : "positive"}>{position.management.title}</StatusBadge><StatusBadge tone={tone}>Data {position.freshness.status}</StatusBadge></div>} />
          <div className="dashboard-metrics">
            <MetricCard label="Quantity" value={quantity(p.quantity)} detail="Units held" />
            <MetricCard label="Average cost" value={money(p.averageCost, p.currency)} detail="Ledger cost basis" />
            <MetricCard label="Latest price" value={money(p.marketPrice, p.currency)} detail={(position.asOf ?? "No dated quote") + " · " + position.source} />
            <MetricCard label="Market value" value={money(p.marketValue, p.currency)} detail="Current valuation" />
            <MetricCard label="Unrealised P/L" value={money(p.unrealizedPnl, p.currency)} detail="Open-position result" tone={p.unrealizedPnl == null ? "default" : p.unrealizedPnl >= 0 ? "positive" : "negative"} />
            <MetricCard label="Realised P/L" value={p.realizedPnl == null ? "Incomplete history" : money(p.realizedPnl, p.currency)} detail="Recorded sales" />
          </div>
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="02 / Price history" title="Position chart" description={position.assetType === "mmf" ? "Manual NAV instruments do not have an equity candle series." : "Select a point on the close-price line to inspect its date, high, low and close."} />
          {position.assetType === "mmf" ? <Card><EmptyState title="Chart not applicable" description="MMF valuation is based on manual NAV records, not daily equity candles." /></Card>
            : chartState.status === "loading" || chartState.status === "idle" ? <Card><p className="dashboard-feedback" role="status">Loading price history…</p></Card>
            : chartState.status === "error" ? <Card><EmptyState title="Price history unavailable" description={chartState.message} /></Card>
            : !chart || !visibleCandles.length ? <Card><EmptyState title="No candles in this range" description="Choose a longer date range. The Worker has not returned chart data for this period." /></Card>
            : <Card>
              <div className="position-chart-toolbar">
                <div><strong>{chart.ticker}</strong><small>{chart.source} · {chart.asOf ?? "Undated"}</small></div>
                <div className="position-range-controls" aria-label="Chart date range">{(["1M","3M","6M","1Y","ALL"] as const).map(item=><Button key={item} size="small" variant={range===item?"primary":"secondary"} aria-pressed={range===item} onClick={()=>{setRange(item);setSelectedIndex(null)}}>{item}</Button>)}</div>
              </div>
              <div className="position-chart-decision">
                <div className="position-chart-decision-heading">
                  <div><span className="position-chart-kicker">HOLDING STATUS</span><strong>{position.management.title}</strong></div>
                  <StatusBadge tone={position.management.actionLabel === "Exit Review" ? "negative" : position.management.actionLabel === "Reduce Risk" ? "caution" : "info"}>{position.management.actionLabel}</StatusBadge>
                </div>
                <p>{position.management.action}</p>
                {position.management.reasons.length ? <ul>{position.management.reasons.map((reason,index)=><li key={index}>{reason}</li>)}</ul> : <p className="muted">No additional management flags were returned.</p>}
                <small>Rule-based portfolio assessment · review only, no order is placed automatically.</small>
              </div>
              {chartGeometry ? <div className="position-chart-wrap">
                <svg className="position-price-chart" viewBox="0 0 1000 250" role="img" aria-label={chart.ticker + " historical closing prices"}>
                  <line x1="24" x2="976" y1="224" y2="224" className="position-chart-axis" />
                  {chart.levels.averageCost > 0 ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.averageCost)} y2={chartGeometry.y(chart.levels.averageCost)} className="position-chart-average" /> : null}
                  {chart.levels.stopLoss !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.stopLoss)} y2={chartGeometry.y(chart.levels.stopLoss)} className="position-chart-stop" /> : null}
                  {trailingStop !== null ? <line x1="24" x2="976" y1={chartGeometry.y(trailingStop)} y2={chartGeometry.y(trailingStop)} className="position-chart-trailing" /> : null}
                  {chart.levels.takeProfit1 !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.takeProfit1)} y2={chartGeometry.y(chart.levels.takeProfit1)} className="position-chart-target" /> : null}
                  {chart.levels.takeProfit2 !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.takeProfit2)} y2={chartGeometry.y(chart.levels.takeProfit2)} className="position-chart-target position-chart-target-secondary" /> : null}
                  {chart.levels.latestClose !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.latestClose)} y2={chartGeometry.y(chart.levels.latestClose)} className="position-chart-current" /> : null}
                  <path d={chartGeometry.path} className="position-chart-line" />
                  {visibleCandles.map((candle,index)=><circle key={candle.timestamp} cx={chartGeometry.x(index)} cy={chartGeometry.y(candle.close)} r={selectedIndex===index?6:3.2} className={selectedIndex===index?"position-chart-point selected":"position-chart-point"} tabIndex={0} role="button" aria-label={dateLabel(candle.date)+" close "+money(candle.close,chart.currency)} onClick={()=>setSelectedIndex(index)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setSelectedIndex(index)}}} />)}
                </svg>
                <div className="position-chart-legend"><span><i className="legend-close"/>Historical close</span><span><i className="legend-current"/>Latest close {money(chart.levels.latestClose,chart.currency)}</span><span><i className="legend-cost"/>Average cost {money(chart.levels.averageCost,chart.currency)}</span><span><i className="legend-stop"/>Stop loss {money(chart.levels.stopLoss,chart.currency)}</span>{trailingStop !== null ? <span><i className="legend-trailing"/>Trailing stop {money(trailingStop,chart.currency)}</span> : null}<span><i className="legend-target"/>TP1 {money(chart.levels.takeProfit1,chart.currency)}</span><span><i className="legend-target-secondary"/>TP2 {money(chart.levels.takeProfit2,chart.currency)}</span></div>
              </div> : null}
              <div className="position-candle-detail" aria-live="polite">
                {selectedCandle ? <><strong>{dateLabel(selectedCandle.date)}</strong><span>High {money(selectedCandle.high,chart.currency)}</span><span>Low {money(selectedCandle.low,chart.currency)}</span><span>Close {money(selectedCandle.close,chart.currency)}</span></>
                  : <span>Select a chart point to inspect its candle details.</span>}
              </div>
            </Card>}
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="03 / Technical evidence" title="Levels and indicators" description="Technical values are supplied by the Worker. Missing values remain unavailable, not zero." />
          {position.assetType === "mmf" ? <Card><EmptyState title="Technical indicators not applicable" description="MMF holdings are evaluated using NAV and ledger evidence." /></Card>
            : chart ? <div className="dashboard-metrics">
              <MetricCard label="Stop loss" value={money(chart.levels.stopLoss,p.currency)} detail={"Technical stop "+money(chart.levels.technicalStop,p.currency)} />
              <MetricCard label="Take profit 1" value={money(chart.levels.takeProfit1,p.currency)} detail={"TP2 "+money(chart.levels.takeProfit2,p.currency)} />
              <MetricCard label="RSI (14)" value={chart.indicators.rsi14 ?? "Unavailable"} detail={chart.indicators.signal.label} />
              <MetricCard label="ATR (14)" value={money(chart.indicators.atr14,p.currency)} detail={chart.indicators.atrPct == null ? "ATR% unavailable" : chart.indicators.atrPct.toFixed(2)+"% of price"} />
              <MetricCard label="Evidence quality" value={chart.evidence ? chart.evidence.score+"/100" : "Unavailable"} detail={chart.evidence?.confidence ?? "Not assessed"} />
              <MetricCard label="Management" value={chart.management.status.replaceAll("_"," ")} detail={chart.management.action} />
            </div> : <Card><p className="dashboard-feedback">Technical evidence will appear when chart data is available.</p></Card>}
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="04 / Management" title={position.assetType === "mmf" ? "Money-market fund" : "Management decision"} description="Decision and review state is supplied by the deterministic Worker report." />
          <Card>
            <div className="position-detail-summary">
              <div><span>Market data source</span><strong>{position.source}</strong></div>
              <div><span>Quote timestamp</span><strong>{position.asOf ?? "Undated / unavailable"}</strong></div>
              <div><span>Sellable</span><strong>{position.sellable ? "Yes" : "No"}</strong></div>
              <div><span>Asset type</span><strong>{position.assetType.toUpperCase()}</strong></div>
              <div><span>Management status</span><strong>{position.management.status.replaceAll("_"," ")}</strong></div>
              <div><span>Recommended review</span><strong>{position.management.action}</strong></div>
            </div>
            <p className="position-management-note">{position.management.reasons.join(" ")}</p>
            <div className="position-detail-actions"><Button onClick={onOpenAnalyser}>Open saved news and AI analysis</Button></div>
          </Card>
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="05 / Exit planning" title="Projected exit outcomes" description="Deterministic average-cost scenarios using the current TP1, TP2 and protective stop. TP2 assumes TP1 has filled first." />
          <Card>
            {position.assetType === "mmf" || !position.sellable ? <EmptyState title="Exit ladder not applicable" description="This instrument is not eligible for equity-style partial exit planning." />
              : !exitPlan?.configured ? <EmptyState title="Partial exit sizing unavailable" description={exitPlan?.decision.reason ?? "A clean target ladder or verified trading increment is required before TP allocations can be calculated."} />
              : <div className="exit-projection-wrap">
                <div className="exit-projection-summary">
                  <div><span>TP1 allocation</span><strong>{pct(exitPlan.tp1ActualFraction === null ? null : exitPlan.tp1ActualFraction * 100)}</strong><small>{exitPlan.tp1Quantity === null ? "Unavailable" : quantity(exitPlan.tp1Quantity) + " units"}</small></div>
                  <div><span>Remaining after TP1</span><strong>{exitPlan.tp1Remaining === null ? "Unavailable" : quantity(exitPlan.tp1Remaining)}</strong><small>{exitPlan.tp1AlreadyFilled ? "TP1 already recorded" : "Held for TP2"}</small></div>
                  <div><span>TP2 allocation</span><strong>{pct(exitProjection?.tp2.sellPctOfCurrent)}</strong><small>{exitPlan.tp2QuantityAfterTp1 === null ? "Unavailable" : quantity(exitPlan.tp2QuantityAfterTp1) + " units · after TP1"}</small></div>
                </div>
                <div className="activity-table-wrap">
                  <table className="activity-table exit-projection-table">
                    <thead><tr><th>Scenario</th><th>Price</th><th>Units</th><th>Sell %</th><th>Gross P/L</th><th>Est. fees</th><th>Net P/L</th></tr></thead>
                    <tbody>
                      {([
                        ["TP1", position.bracket.takeProfit1, exitProjection?.tp1],
                        ["TP2 after TP1", position.bracket.takeProfit2, exitProjection?.tp2],
                        ["Stop", position.bracket.stopLoss, exitProjection?.stop],
                      ] as const).map(([label, price, leg]) => <tr key={label}>
                        <td><strong>{label}</strong></td>
                        <td>{money(price,p.currency)}</td>
                        <td>{leg?.quantity == null ? "Unavailable" : quantity(leg.quantity)}</td>
                        <td>{pct(leg?.sellPctOfCurrent)}</td>
                        <td>{exitPnl(leg?.grossPnl)}</td>
                        <td>{leg?.estimatedFees ? money(leg.estimatedFees.totalKnownFees,leg.estimatedFees.currency) + (leg.estimatedFees.completeness === "partial" ? " · partial" : "") : "Unavailable"}</td>
                        <td>{exitPnl(leg?.netPnl)}</td>
                      </tr>)}
                    </tbody>
                  </table>
                </div>
                <div className="exit-projection-notes">
                  <p>{exitProjection?.note ?? "Projected P/L is calculated by the Worker, not by AI."}</p>
                  {exitPlan.notes.map((note,index)=><small key={index}>{note}</small>)}
                  {exitProjection?.tp2.sellPctOfRemaining !== null && exitProjection?.tp2.sellPctOfRemaining !== undefined ? <small>TP2 is {pct(exitProjection.tp2.sellPctOfRemaining)} of the post-TP1 remainder, and {pct(exitProjection.tp2.sellPctOfCurrent)} of the currently recorded holding.</small> : null}
                  <small>Hypothetical gross and net P/L are measured against the current average cost. Net P/L deducts estimated sell fees. A US net estimate is withheld if the required USD/MYR stamp-duty conversion is unavailable. This is a read-only scenario, not an order.</small>
                </div>
              </div>}
          </Card>
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="06 / Position history" title="Recorded transactions" description="Ledger records for this holding. Older records can be loaded from Activity." />
          <Card>
            {history.status === "loading" ? <p className="dashboard-feedback" role="status">Loading position transactions…</p>
              : history.status === "error" ? <EmptyState title="Transaction history unavailable" description={history.message ?? "History could not be loaded."} />
              : !history.data?.transactions.length ? <EmptyState title="No recorded transactions" description="No buy or sell ledger entries were returned for this holding." />
              : <div className="activity-table-wrap"><table className="activity-table"><thead><tr><th>Date</th><th>Side</th><th>Quantity</th><th>Price</th><th>Fee</th><th>Total</th></tr></thead><tbody>
                {history.data.transactions.map(row => { const currency = row.currency ?? p.currency; const total = row.qty * row.price + (row.side === "buy" ? row.fee : -row.fee); return <tr key={row.id}><td>{new Date(row.ts).toLocaleString("en-MY")}</td><td><StatusBadge tone={row.side === "buy" ? "info" : "caution"}>{row.side}</StatusBadge></td><td>{quantity(row.qty)}</td><td>{money(row.price,currency)}</td><td>{money(row.fee,currency)}</td><td>{money(total,currency)}</td></tr>; })}
              </tbody></table></div>}
            <div className="position-detail-actions"><Button size="small" variant="secondary" onClick={onBack}>Return to trade ticket and full ledger</Button></div>
          </Card>
        </section>
        <section className="dashboard-section">
          <SectionHeading eyebrow="07 / Saved research" title="Holding news and AI reviews" description="News is discovery context, not verified fact. AI commentary does not change deterministic levels or decisions." />
          <Card>
            <div className="position-research-toolbar">
              <div><strong>News coverage</strong><small>{research.news?.positions?.find((item: any) => item.ticker === ticker)?.newsStatus ?? (research.status === "loading" ? "Loading saved news…" : "No coverage status")}</small></div>
              <Button size="small" variant="secondary" disabled={researchBusy} onClick={() => void refreshPositionNews()}>{researchBusy ? "Working…" : "Refresh news"}</Button>
            </div>
            {research.news?.positions?.find((item: any) => item.ticker === ticker)?.articles?.length
              ? research.news.positions.find((item: any) => item.ticker === ticker).articles.map((article: any, index: number) => {
                const href = typeof article.url === "string" ? safeNewsUrl(article.url) : undefined;
                return <div className="position-news-item" key={article.url || index}>
                  {href ? <a href={href} target="_blank" rel="noopener noreferrer">{article.title}</a> : <strong>{article.title}</strong>}
                  <small>{article.publisher ?? "Publisher unavailable"} · {article.publishedAt ? new Date(article.publishedAt).toLocaleDateString("en-MY") : "Undated"}</small>
                </div>;
              })
              : <p className="muted">No saved headlines were returned. An empty result does not mean no material news exists.</p>}
          </Card>
          <Card>
            <div className="position-research-toolbar">
              <div><strong>Saved AI analysis</strong><small>{research.analyses.length ? research.analyses.length + " saved review(s)" : "No saved review yet"}</small></div>
              <Button size="small" disabled={researchBusy} onClick={() => void runHoldingReview()}>{researchBusy ? "Analysing…" : research.analyses.length ? "Refresh AI review" : "Analyse with AI"}</Button>
            </div>
            {research.analyses.length ? research.analyses.map((analysis,index) => <details className="position-saved-analysis" key={analysis.id} open={index===0}>
              <summary>{index===0 ? "Latest" : "Previous"} · {new Date(analysis.createdAt).toLocaleString("en-MY")} · {analysis.provider}/{analysis.model}</summary>
              <p>{analysis.text}</p><small>News snapshot: {analysis.newsRetrievedAt} · Portfolio report: {analysis.reportGeneratedAt}</small>
            </details>) : <p className="muted">Saved provider/model metadata and review text will appear here after an analysis is run.</p>}
            {research.message ? <p className="form-warning" role="alert">{research.message}</p> : null}
          </Card>
        </section>
        <p className="ledger-hint">Portfolio snapshot generated {new Date(state.generatedAt).toLocaleString("en-MY")}. All accounting and decision values are supplied by the Worker; this screen does not recalculate portfolio values or decisions.</p>
      </>;
    })() : null}
  </main>;
}

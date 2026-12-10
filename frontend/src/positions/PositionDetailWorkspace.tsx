import { useEffect, useMemo, useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { DashboardResponse } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { loadPositionChart, type PositionChartResponse } from "../api/research";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";
import "./position-detail.css";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; position: ComputedReportPosition; generatedAt: string };
type ChartState = { status: "idle" | "loading" } | { status: "error"; message: string } | { status: "ready"; data: PositionChartResponse };
type Range = "1M" | "3M" | "6M" | "1Y" | "ALL";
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

  const visibleCandles = useMemo(() => {
    if (chartState.status !== "ready") return [];
    const candles = chartState.data.candles;
    if (range === "ALL" || !candles.length) return candles;
    const days = range === "1M" ? 31 : range === "3M" ? 93 : range === "6M" ? 186 : 366;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return candles.filter(candle => candle.timestamp * 1000 >= cutoff);
  }, [chartState, range]);

  const selectedCandle = selectedIndex === null ? null : visibleCandles[selectedIndex] ?? null;
  const chartGeometry = useMemo(() => {
    if (!visibleCandles.length) return null;
    const values = visibleCandles.flatMap(candle => [candle.high, candle.low, candle.close]);
    const min = Math.min(...values), max = Math.max(...values);
    const padding = Math.max((max - min) * 0.08, Math.abs(max) * 0.002, 0.000001);
    const low = min - padding, high = max + padding, span = high - low;
    const x = (index: number) => visibleCandles.length === 1 ? 500 : 24 + index * 952 / (visibleCandles.length - 1);
    const y = (value: number) => 224 - ((value - low) / span) * 200;
    return { x, y, path: visibleCandles.map((candle, index) => (index ? "L" : "M") + x(index).toFixed(2) + "," + y(candle.close).toFixed(2)).join(" "), low, high };
  }, [visibleCandles]);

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
      return <>
        <section className="dashboard-section">
          <SectionHeading eyebrow="01 / Position identity" title={position.name} description={p.ticker + " · " + p.currency + " · " + position.assetType.toUpperCase()} action={<StatusBadge tone={tone}>{position.freshness.status}</StatusBadge>} />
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
              {chartGeometry ? <div className="position-chart-wrap">
                <svg className="position-price-chart" viewBox="0 0 1000 250" role="img" aria-label={chart.ticker + " historical closing prices"}>
                  <line x1="24" x2="976" y1="224" y2="224" className="position-chart-axis" />
                  {chart.levels.averageCost > 0 ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.averageCost)} y2={chartGeometry.y(chart.levels.averageCost)} className="position-chart-average" /> : null}
                  {chart.levels.stopLoss !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.stopLoss)} y2={chartGeometry.y(chart.levels.stopLoss)} className="position-chart-stop" /> : null}
                  {chart.levels.takeProfit1 !== null ? <line x1="24" x2="976" y1={chartGeometry.y(chart.levels.takeProfit1)} y2={chartGeometry.y(chart.levels.takeProfit1)} className="position-chart-target" /> : null}
                  <path d={chartGeometry.path} className="position-chart-line" />
                  {visibleCandles.map((candle,index)=><circle key={candle.timestamp} cx={chartGeometry.x(index)} cy={chartGeometry.y(candle.close)} r={selectedIndex===index?6:3.2} className={selectedIndex===index?"position-chart-point selected":"position-chart-point"} tabIndex={0} role="button" aria-label={dateLabel(candle.date)+" close "+money(candle.close,chart.currency)} onClick={()=>setSelectedIndex(index)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setSelectedIndex(index)}}} />)}
                </svg>
                <div className="position-chart-legend"><span><i className="legend-close"/>Close</span><span><i className="legend-cost"/>Average cost</span><span><i className="legend-stop"/>Stop loss</span><span><i className="legend-target"/>TP1</span></div>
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
        <p className="ledger-hint">Portfolio snapshot generated {new Date(state.generatedAt).toLocaleString("en-MY")}. All accounting and decision values are supplied by the Worker; this screen does not recalculate portfolio values or decisions.</p>
      </>;
    })() : null}
  </main>;
}

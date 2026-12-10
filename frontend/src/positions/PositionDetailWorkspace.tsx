import { useEffect, useState } from "react";
import type { ComputedReportPosition } from "../../../src/calc/report";
import type { DashboardResponse } from "../api/contracts";
import { loadDashboard } from "../api/dashboard";
import { Button, Card, EmptyState, MetricCard, SectionHeading, StatusBadge } from "../components/ui";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; position: ComputedReportPosition; generatedAt: string };
const money = (value: number | null | undefined, currency: string) => value == null || !Number.isFinite(value)
  ? "Unavailable" : new Intl.NumberFormat("en-MY", { style: "currency", currency, maximumFractionDigits: 3 }).format(value);
const quantity = (value: number) => new Intl.NumberFormat("en-MY", { maximumFractionDigits: 6 }).format(value);

export function PositionDetailWorkspace({ ticker, onBack, onOpenAnalyser }: {
  ticker: string;
  onBack: () => void;
  onOpenAnalyser: () => void;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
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

  return <main className="dashboard-main position-detail-screen">
    <div className="dashboard-heading">
      <div><p className="eyebrow">PORTFOLIO / POSITION</p><h1>Position detail</h1><p className="muted">A dedicated view of accounting, valuation and the latest portfolio evidence.</p></div>
      <div className="position-detail-actions"><Button variant="secondary" size="small" onClick={onBack}>Back to portfolio</Button><Button variant="secondary" size="small" onClick={() => setRefresh(value => value + 1)}>Refresh</Button></div>
    </div>
    {state.status === "loading" ? <Card><p className="dashboard-feedback" role="status">Loading position…</p></Card> : null}
    {state.status === "error" ? <Card><EmptyState title="Position unavailable" description={state.message} action={<Button onClick={onBack}>Return to portfolio</Button>} /></Card> : null}
    {state.status === "ready" ? (() => {
      const { position } = state;
      const p = position.portfolio;
      const tone = position.freshness.status === "fresh" ? "positive" : position.freshness.status === "stale" ? "caution" : "neutral";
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
          <SectionHeading eyebrow="02 / Management" title={position.assetType === "mmf" ? "Money-market fund" : "Market analysis"} description={position.assetType === "mmf" ? "Manual NAV instruments are not treated as equity candle series." : "Technical levels, selected-candle interaction and the full research panel are restored in the next position-detail phases."} />
          <Card>
            <div className="position-detail-summary">
              <div><span>Market data source</span><strong>{position.source}</strong></div>
              <div><span>Quote timestamp</span><strong>{position.asOf ?? "Undated / unavailable"}</strong></div>
              <div><span>Sellable</span><strong>{position.sellable ? "Yes" : "No"}</strong></div>
              <div><span>Asset type</span><strong>{position.assetType.toUpperCase()}</strong></div>
            </div>
            <div className="position-detail-actions"><Button onClick={onOpenAnalyser}>Open technical analysis, news and saved AI reviews</Button></div>
          </Card>
        </section>
        <p className="ledger-hint">Portfolio snapshot generated {new Date(state.generatedAt).toLocaleString("en-MY")}. All figures are supplied by the Worker report; this screen does not recalculate portfolio values or decisions.</p>
      </>;
    })() : null}
  </main>;
}
